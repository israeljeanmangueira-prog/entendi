import { carregarBase, type Base } from "@/lib/knowledge/base";
import { avisoDeFallback, ErroLLM, type ClienteLLM, type MotivoFallback } from "@/lib/llm";
import { config } from "@/lib/config";
import { regrasLocais } from "@/lib/llm/heuristico";
import { logEvento } from "@/lib/log";
import { NOMES_CAMPOS, type CamposConfirmados, type CamposNormalizados, type ClassificacaoLLM, type ExtracaoLLM, type RespostaAnalisar } from "@/lib/schemas";
import { normalizarExtracao, rebaixarPorQualidadeOCR, LIMIAR_CONFIANCA } from "./extract";
import { ingerir } from "./ingest";
import { ErroOCRIlegivel, ErroOCRTempo, extrairTexto, type ResultadoOCR } from "./ocr";
import { desmascarar, redigir, type ResultadoRedacao } from "./redact";
import { alertasDeRegras, validarCampos } from "./validate";

export interface OpcoesAnalise {
  base?: Base;
  /** Classificar e extrair numa chamada só (padrão: LLM_CLASSIFY_AND_EXTRACT_TOGETHER). */
  combinado?: boolean;
  /** Fim do orçamento de tempo do documento (epoch ms). O cliente LLM recebe o mesmo prazo. */
  prazoFinal?: number;
  /** Redator de PII (padrão: redigir). Injetável para testar o caminho fail-closed. */
  redator?: (texto: string) => ResultadoRedacao;
}

/** Diagnóstico para o eval. NUNCA vai para log nem para o cliente. */
export interface Diagnostico {
  ocr?: Pick<ResultadoOCR, "confianca" | "metodo" | "variante">;
  textoOCR?: string;
  textoEnviado?: string;
  erroOCR?: "tempo" | "falha" | "ilegivel";
  classificacao?: ClassificacaoLLM;
  /** de onde veio cada campo: regras locais ou LLM */
  origemCampos?: Record<string, "regras" | "llm">;
  /** se o substituto determinístico entrou no lugar do Gemini, e por quê */
  fallback?: MotivoFallback | null;
  etapaFinal: string;
}

const LETRAS_MINIMAS = 40;
const CONFIANCA_OCR_MINIMA = 0.3;

/**
 * Pipeline até a tela de confirmação: ingest → OCR local → redação de PII → classify → extract → validate.
 * Só texto JÁ mascarado vai para o LLM. Nenhuma imagem sai do servidor. Nada é gravado.
 */
export async function analisarDocumento(
  bytes: Uint8Array,
  llm: ClienteLLM,
  hoje: string,
  opcoes: OpcoesAnalise = {},
): Promise<{ resposta: RespostaAnalisar; diag: Diagnostico }> {
  const diag: Diagnostico = { etapaFinal: "ingest" };
  const t0 = Date.now();

  // 1. ingest
  const ing = ingerir(bytes);
  if (!ing.ok) {
    logEvento("ingest", `rejeitado_${ing.erro}`);
    return { resposta: { ok: false, motivo: "arquivo_invalido", mensagem: ing.mensagem }, diag };
  }

  // 2. OCR local
  diag.etapaFinal = "ocr";
  let ocr: ResultadoOCR;
  try {
    ocr = await extrairTexto(ing.tipo, ing.bytes, opcoes.prazoFinal);
  } catch (e) {
    if (e instanceof ErroOCRIlegivel) {
      logEvento("ocr", "ilegivel_sondagem", { ms: Date.now() - t0 });
      diag.erroOCR = "ilegivel";
      diag.classificacao = { tipo: "ilegivel", motivo: "sondagem do OCR" };
      return { resposta: respostaIlegivel(), diag };
    }
    // tempo esgotado ou arquivo corrompido: trata como ilegível (sem registrar a mensagem do erro)
    logEvento("ocr", e instanceof ErroOCRTempo ? "tempo_esgotado" : "falha", { ms: Date.now() - t0 });
    diag.erroOCR = e instanceof ErroOCRTempo ? "tempo" : "falha";
    diag.classificacao = { tipo: "ilegivel", motivo: "falha no OCR" };
    return { resposta: respostaIlegivel(), diag };
  }
  diag.ocr = { confianca: ocr.confianca, metodo: ocr.metodo, variante: ocr.variante };
  diag.textoOCR = ocr.texto;
  logEvento("ocr", "concluido", { ms: Date.now() - t0, confianca: Math.round(ocr.confianca * 100), linhas: ocr.linhas.length });

  // 3. redação de PII (antes de qualquer chamada externa)
  diag.etapaFinal = "redact";
  const red = (opcoes.redator ?? redigir)(ocr.texto);
  const total = Object.values(red.contagem).reduce((a, b) => a + (b ?? 0), 0);
  logEvento("redact", "concluido", { mascarados: total });
  diag.textoEnviado = red.texto;
  if (!red.seguro) {
    // FAIL-CLOSED: redação com erro, texto grande demais ou dado pessoal residual => só regras locais
    logEvento("redact", `inseguro_${red.motivo}`, { residuos: red.residuos.length });
  }
  // classificação/extração: provedor (texto mascarado) ou regras locais (quando a redação não é segura)
  const viaLLM = {
    classificarEExtrair: () => (red.seguro ? llm.classificarEExtrair(red.texto) : Promise.resolve(regrasLocais.classificarEExtrair(red.texto))),
    classificar: () => (red.seguro ? llm.classificar(red.texto) : Promise.resolve(regrasLocais.classificar(red.texto))),
    extrair: () => (red.seguro ? llm.extrair(red.texto) : Promise.resolve(regrasLocais.extrair(red.texto))),
  };
  const motivoFallback = () => (red.seguro ? (llm.fallback?.() ?? null) : "privacidade");

  // 4. classify (pré-checagem determinística de legibilidade, sem gastar cota)
  diag.etapaFinal = "classify";
  const letras = red.texto.replace(/[^A-Za-zÀ-ú]/g, "").length;
  if (letras < LETRAS_MINIMAS || ocr.confianca < CONFIANCA_OCR_MINIMA) {
    diag.classificacao = { tipo: "ilegivel", motivo: "pré-checagem" };
    logEvento("classify", "ilegivel_pre_checagem", { letras });
    return { resposta: respostaIlegivel(), diag };
  }
  const combinado = opcoes.combinado ?? config().LLM_CLASSIFY_AND_EXTRACT_TOGETHER;
  const ajustarOCR = (c: CamposNormalizados) =>
    rebaixarPorQualidadeOCR(c, {
      confianca: ocr.confianca,
      linhasMascaradas: red.texto.split("\n"),
      confiancasLinhas: ocr.linhas.map((l) => l.confianca),
    });
  // o "LLM" de LLM_PROVIDER=none é o próprio conjunto de regras: não há o que complementar
  const temProvedor = red.seguro && llm.nome !== "heuristico";

  // 4-5. REGRAS PRIMEIRO (locais, sem custo). O LLM só entra quando as regras não resolvem.
  const regras = regrasLocais.classificarEExtrair(red.texto);
  let cls: ClassificacaoLLM;
  let campos: CamposNormalizados | null = null;
  const origem: Record<string, "regras" | "llm"> = {};
  try {
    if (regras.tipo === "notificacao_autuacao" || regras.tipo === "notificacao_penalidade") {
      // as regras reconheceram o título: a classificação delas vale
      cls = { tipo: regras.tipo, motivo: regras.motivo };
      diag.etapaFinal = "extract";
      const dasRegras = ajustarOCR(normalizarExtracao(regras.campos!, red.texto));
      campos = dasRegras;
      for (const n of NOMES_CAMPOS) origem[n] = "regras";
      // campos vazios ou incertos nas regras: pede ao LLM (uma chamada) e usa o dele só onde for melhor
      const precisam = NOMES_CAMPOS.filter((n) => dasRegras[n].status !== "ok");
      if (temProvedor && precisam.length > 0) {
        const doLLM = ajustarOCR(normalizarExtracao(await viaLLM.extrair(), red.texto));
        for (const n of precisam) {
          const l = doLLM[n];
          // o LLM vale quando é confiável ou pelo menos tão seguro quanto as regras (foto ruim rebaixa os dois)
          if (l.valor !== null && (l.status === "ok" || dasRegras[n].valor === null || l.confianca >= dasRegras[n].confianca)) {
            dasRegras[n] = l;
            origem[n] = "llm";
          }
        }
      }
    } else if (temProvedor) {
      // as regras não reconheceram (carta sem rótulos, layout novo, outro documento): o LLM decide
      let extraido: ExtracaoLLM | null = null;
      if (combinado) {
        const r = await viaLLM.classificarEExtrair();
        cls = { tipo: r.tipo, motivo: r.motivo };
        extraido = r.campos;
      } else {
        cls = await viaLLM.classificar();
      }
      if (cls.tipo === "notificacao_autuacao" || cls.tipo === "notificacao_penalidade") {
        diag.etapaFinal = "extract";
        campos = ajustarOCR(normalizarExtracao(extraido ?? (await viaLLM.extrair()), red.texto));
        for (const n of NOMES_CAMPOS) origem[n] = "llm";
      }
    } else {
      cls = { tipo: regras.tipo, motivo: regras.motivo };
    }
  } catch (e) {
    return { resposta: erroLLM(e, diag.etapaFinal === "extract" ? "extract" : "classify"), diag };
  }
  diag.classificacao = cls;
  diag.origemCampos = origem;
  diag.fallback = motivoFallback();
  if (cls.tipo === "ilegivel") return { resposta: respostaIlegivel(), diag };
  if (cls.tipo === "outro" || !campos) {
    logEvento("classify", "nao_suportado");
    return {
      resposta: {
        ok: false,
        motivo: "nao_suportado",
        mensagem:
          "Este documento não parece ser uma notificação de multa de trânsito. Por enquanto, o Entendi só explica notificações de autuação e de penalidade.",
      },
      diag,
    };
  }

  // tipo do documento: compara extração x classificação
  const tipoCls = cls.tipo === "notificacao_penalidade" ? "penalidade" : "autuacao";
  const tc = campos.tipo_documento;
  if (tc.valor === null) {
    campos.tipo_documento = { valor: tipoCls, original: null, confianca: 0.6, trecho_origem: null, status: "baixa_confianca", motivos: ["Tipo deduzido pelo título do documento. Confira."] };
  } else if (tc.valor !== tipoCls) {
    tc.status = "inconsistente";
    tc.motivos.push("Há sinais dos dois tipos de notificação no documento. Confira o título.");
  } else if (tc.confianca < LIMIAR_CONFIANCA) {
    tc.status = "baixa_confianca";
  }

  // 6. validate
  diag.etapaFinal = "validate";
  campos = validarCampos(campos, hoje);
  const base = opcoes.base ?? carregarBase();
  const alertas = alertasDeRegras(provisorios(campos), base);
  const pendentes = Object.values(campos).filter((c) => c.status !== "ok").length;
  logEvento("validate", "concluido", { pendentes, alertas: alertas.length, ms: Date.now() - t0 });
  diag.etapaFinal = "ok";
  diag.fallback = motivoFallback();
  // valores reais para o próprio usuário conferir (os tokens só existem para o provedor)
  for (const nome of ["orgao_autuador", "descricao", "local"] as const) {
    const c = campos[nome];
    if (c.valor) c.valor = desmascarar(c.valor, red.mapa);
    if (c.original) c.original = desmascarar(c.original, red.mapa);
  }
  return {
    resposta: { ok: true, campos, alertas, tipo: cls.tipo, aviso_llm: avisoDeFallback(diag.fallback) },
    diag,
  };
}

function provisorios(c: CamposNormalizados): CamposConfirmados {
  return {
    orgao_autuador: c.orgao_autuador.valor,
    data_infracao: c.data_infracao.valor,
    data_emissao: c.data_emissao.valor,
    codigo_infracao: c.codigo_infracao.valor,
    descricao: c.descricao.valor,
    valor_centavos: c.valor.valor ? Number(c.valor.valor) : null,
    local: c.local.valor,
    prazo_defesa: c.prazo_defesa.valor,
    tipo_documento: c.tipo_documento.valor === "penalidade" ? "penalidade" : "autuacao",
  };
}

function respostaIlegivel(): RespostaAnalisar {
  return {
    ok: false,
    motivo: "ilegivel",
    mensagem:
      "Não consegui ler este documento. Tente outra foto: com boa luz, sem sombra, com o papel inteiro aparecendo e sem tremer.",
  };
}

/** Só acontece se até o substituto determinístico falhar (o cliente de produção tem fallback). */
function erroLLM(e: unknown, etapa: "classify" | "extract"): RespostaAnalisar {
  const cod = e instanceof ErroLLM ? e.codigo : "desconhecido";
  logEvento(etapa, `erro_llm_${cod}`);
  return {
    ok: false,
    motivo: "erro_interno",
    mensagem: "Não consegui analisar o documento agora. Tente de novo em alguns minutos.",
  };
}

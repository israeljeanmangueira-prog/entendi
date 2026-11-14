import { carregarBase, type Base } from "@/lib/knowledge/base";
import { ErroLLM, type ClienteLLM } from "@/lib/llm";
import { logEvento } from "@/lib/log";
import type { CamposConfirmados, CamposNormalizados, ClassificacaoLLM, RespostaAnalisar } from "@/lib/schemas";
import { normalizarExtracao, LIMIAR_CONFIANCA } from "./extract";
import { ingerir } from "./ingest";
import { ErroOCRTempo, extrairTexto, tarjarImagem, type ResultadoOCR } from "./ocr";
import { redigir } from "./redact";
import { alertasDeRegras, validarCampos } from "./validate";

export interface OpcoesAnalise {
  /** "off" (padrão): só texto mascarado sai do servidor. "redacted_image": envia também a imagem com tarjas. */
  visionMode?: "off" | "redacted_image";
  base?: Base;
}

/** Diagnóstico para o eval. NUNCA vai para log nem para o cliente. */
export interface Diagnostico {
  ocr?: Pick<ResultadoOCR, "confianca" | "metodo">;
  textoOCR?: string;
  textoEnviado?: string;
  imagemEnviada?: boolean;
  erroOCR?: "tempo" | "falha";
  classificacao?: ClassificacaoLLM;
  etapaFinal: string;
}

const LETRAS_MINIMAS = 40;
const CONFIANCA_OCR_MINIMA = 0.3;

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
  const usarImagem = opcoes.visionMode === "redacted_image" && ing.tipo !== "pdf";
  let ocr: ResultadoOCR;
  try {
    ocr = await extrairTexto(ing.tipo, ing.bytes, usarImagem);
  } catch (e) {
    // tempo esgotado ou arquivo corrompido: trata como ilegível (sem registrar a mensagem do erro)
    logEvento("ocr", e instanceof ErroOCRTempo ? "tempo_esgotado" : "falha", { ms: Date.now() - t0 });
    diag.erroOCR = e instanceof ErroOCRTempo ? "tempo" : "falha";
    diag.classificacao = { tipo: "ilegivel", motivo: "falha no OCR" };
    return { resposta: respostaIlegivel(), diag };
  }
  diag.ocr = { confianca: ocr.confianca, metodo: ocr.metodo };
  diag.textoOCR = ocr.texto;
  logEvento("ocr", "concluido", { ms: Date.now() - t0, confianca: Math.round(ocr.confianca * 100), linhas: ocr.linhas.length });

  // 3. redação de PII (antes de qualquer chamada externa)
  diag.etapaFinal = "redact";
  const red = redigir(ocr.texto);
  const total = Object.values(red.contagem).reduce((a, b) => a + (b ?? 0), 0);
  logEvento("redact", "concluido", { mascarados: total });
  let imagemTarjada: Uint8Array | undefined;
  if (usarImagem && ocr.imagemProcessada) {
    const originais = ocr.linhas.map((l) => l.texto);
    const redigidas = redigir(originais.join("\n")).texto.split("\n");
    imagemTarjada = await tarjarImagem(ocr.imagemProcessada, ocr.linhas, (i) => redigidas[i] !== originais[i]);
  }
  diag.textoEnviado = red.texto;
  diag.imagemEnviada = Boolean(imagemTarjada);

  // 4. classify (pré-checagem determinística de legibilidade)
  diag.etapaFinal = "classify";
  const letras = red.texto.replace(/[^A-Za-zÀ-ú]/g, "").length;
  if (letras < LETRAS_MINIMAS || ocr.confianca < CONFIANCA_OCR_MINIMA) {
    diag.classificacao = { tipo: "ilegivel", motivo: "pré-checagem" };
    logEvento("classify", "ilegivel_pre_checagem", { letras });
    return { resposta: respostaIlegivel(), diag };
  }
  let cls: ClassificacaoLLM;
  try {
    cls = await llm.classificar(red.texto);
  } catch (e) {
    return { resposta: erroLLM(e, "classify"), diag };
  }
  diag.classificacao = cls;
  if (cls.tipo === "ilegivel") return { resposta: respostaIlegivel(), diag };
  if (cls.tipo === "outro") {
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

  // 5. extract
  diag.etapaFinal = "extract";
  let campos: CamposNormalizados;
  try {
    const ex = await llm.extrair(red.texto, imagemTarjada);
    campos = normalizarExtracao(ex, red.texto);
  } catch (e) {
    return { resposta: erroLLM(e, "extract"), diag };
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
  return { resposta: { ok: true, campos, alertas, tipo: cls.tipo }, diag };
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

function erroLLM(e: unknown, etapa: "classify" | "extract"): RespostaAnalisar {
  const cod = e instanceof ErroLLM ? e.codigo : "desconhecido";
  logEvento(etapa, `erro_llm_${cod}`);
  return {
    ok: false,
    motivo: "erro_interno",
    mensagem: "Não consegui analisar o documento agora. Tente de novo em alguns minutos.",
  };
}

import { config } from "@/lib/config";
import { validarCodigo } from "@/lib/documentos/febraban";
import { carregarBase, type Base } from "@/lib/knowledge/base";
import { avisoDeFallback, ErroLLM, type ClienteLLM, type MotivoFallback } from "@/lib/llm";
import { logEvento } from "@/lib/log";
import type { DadosDocumento } from "@/lib/plugins/documento";
import { fontesDe } from "@/lib/plugins/documento";
import { classificarPorSinais, ID_GENERICO, pluginsHabilitados, type PluginQualquer } from "@/lib/plugins/registro";
import { DESCRICAO_RISCO, type Finding, type ParsedDocument, type ResultadoExtracao } from "@/lib/plugins/tipos";
import type { Achado, CamposNormalizados, RespostaAnalisar, ResultadoDocumento } from "@/lib/schemas";
import { codigosNoTexto, lerCodigosDaImagem, type CodigoEncontrado } from "./barcode";
import { ingerir } from "./ingest";
import { ErroOCRIlegivel, ErroOCRTempo, extrairTexto, type ResultadoOCR } from "./ocr";
import { redigir, type ResultadoRedacao } from "./redact";

export interface OpcoesAnalise {
  base?: Base;
  /** Classificar e extrair numa chamada só (padrão: LLM_CLASSIFY_AND_EXTRACT_TOGETHER). */
  combinado?: boolean;
  /** Fim do orçamento de tempo do documento (epoch ms). O cliente LLM recebe o mesmo prazo. */
  prazoFinal?: number;
  /** Redator de PII (padrão: redigir). Injetável para testar o caminho fail-closed. */
  redator?: (texto: string) => ResultadoRedacao;
  /** Ler código de barras da imagem (padrão: sim). */
  lerCodigos?: boolean;
}

/** Diagnóstico para o eval. NUNCA vai para log nem para o cliente. */
export interface Diagnostico {
  ocr?: Pick<ResultadoOCR, "confianca" | "metodo" | "variante">;
  textoOCR?: string;
  textoEnviado?: string;
  erroOCR?: "tempo" | "falha" | "ilegivel";
  classificacao?: { tipo: string; motivo: string };
  /** plugin que tratou o documento */
  plugin?: string;
  /** de onde veio cada campo: regras locais ou LLM */
  origemCampos?: Record<string, "regras" | "llm">;
  /** se o substituto determinístico entrou no lugar do LLM, e por quê */
  fallback?: MotivoFallback | null;
  /** códigos de barras/linhas encontrados (por fonte) */
  codigos?: { fonte: CodigoEncontrado["fonte"]; valido: boolean }[];
  etapaFinal: string;
}

const LETRAS_MINIMAS = 40;
const CONFIANCA_OCR_MINIMA = 0.3;
const OCR_VAZIO = (metodo: ResultadoOCR["metodo"]): ResultadoOCR => ({ texto: "", confianca: 0, metodo, linhas: [] });

/**
 * Pipeline até a tela de confirmação (seção 9):
 * ingest → código de barras da imagem (local) → OCR local → linhas digitáveis no texto → redação de PII →
 * classificação por SINAIS (texto e códigos) → plugin.extract (regras primeiro; LLM só para o que falta) →
 * plugin.validate. Só texto JÁ mascarado vai ao LLM; nada é gravado.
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

  // 2+3. código de barras da imagem EM PARALELO com o OCR local (um boleto com OCR ruim ainda pode ter
  // código legível; e a leitura do código não atrasa a recusa de um documento ilegível)
  diag.etapaFinal = "ocr";
  const restante = opcoes.prazoFinal ? opcoes.prazoFinal - Date.now() : 30_000;
  const leituraP =
    opcoes.lerCodigos === false
      ? Promise.resolve({ codigos: [], temPix: false })
      : lerCodigosDaImagem(ing.tipo, ing.bytes, hoje, Math.max(500, Math.min(4000, restante / 4))).then((l) => {
          logEvento("barcode", "concluido", { ms: Date.now() - t0, codigos: l.codigos.length, validos: l.codigos.filter((c) => c.resultado.valido).length });
          return l;
        });
  let ocr: ResultadoOCR;
  let leitura: Awaited<typeof leituraP>;
  try {
    ocr = await extrairTexto(ing.tipo, ing.bytes, opcoes.prazoFinal);
    leitura = await leituraP;
  } catch (e) {
    const motivo = e instanceof ErroOCRIlegivel ? "ilegivel" : e instanceof ErroOCRTempo ? "tempo" : "falha";
    logEvento("ocr", motivo === "ilegivel" ? "ilegivel_sondagem" : motivo === "tempo" ? "tempo_esgotado" : "falha", { ms: Date.now() - t0 });
    diag.erroOCR = motivo;
    leitura = await leituraP;
    if (!leitura.codigos.some((c) => c.resultado.valido)) {
      diag.classificacao = { tipo: "ilegivel", motivo: motivo === "ilegivel" ? "sondagem do OCR" : "falha no OCR" };
      return { resposta: respostaIlegivel(), diag };
    }
    // texto ilegível, mas o código de barras foi lido e confere: segue só com o código
    ocr = OCR_VAZIO("nenhum");
  }
  diag.ocr = { confianca: ocr.confianca, metodo: ocr.metodo, variante: ocr.variante };
  diag.textoOCR = ocr.texto;
  logEvento("ocr", "concluido", { ms: Date.now() - t0, confianca: Math.round(ocr.confianca * 100), linhas: ocr.linhas.length });

  const codigos = [...leitura.codigos, ...codigosNoTexto(ocr.texto, hoje)];

  // 4. redação de PII (antes de qualquer chamada externa)
  diag.etapaFinal = "redact";
  const red = (opcoes.redator ?? redigir)(ocr.texto);
  const total = Object.values(red.contagem).reduce((a, b) => a + (b ?? 0), 0);
  logEvento("redact", "concluido", { mascarados: total });
  diag.textoEnviado = red.texto;
  if (!red.seguro) {
    // FAIL-CLOSED: redação com erro, texto grande demais ou dado pessoal residual => só regras locais
    logEvento("redact", `inseguro_${red.motivo}`, { residuos: red.residuos.length });
  }

  // 5. pré-checagem determinística de legibilidade (sem gastar cota); um código válido dispensa o texto
  diag.etapaFinal = "classify";
  const letras = red.texto.replace(/[^A-Za-zÀ-ú]/g, "").length;
  const temCodigoValido = codigos.some((c) => c.resultado.valido);
  if (!temCodigoValido && (letras < LETRAS_MINIMAS || ocr.confianca < CONFIANCA_OCR_MINIMA)) {
    diag.classificacao = { tipo: "ilegivel", motivo: "pré-checagem" };
    logEvento("classify", "ilegivel_pre_checagem", { letras });
    return { resposta: respostaIlegivel(), diag };
  }
  return concluir({ red, ocr, codigos, temPix: leitura.temPix }, llm, hoje, opcoes, diag, t0);
}

/** Linha digitável (ou código de barras) DIGITADA pelo usuário: não há imagem, OCR nem texto. */
export async function analisarLinhaDigitavel(
  entrada: string,
  llm: ClienteLLM,
  hoje: string,
  opcoes: OpcoesAnalise = {},
): Promise<{ resposta: RespostaAnalisar; diag: Diagnostico }> {
  const diag: Diagnostico = { etapaFinal: "linha" };
  const digitos = entrada.replace(/\D/g, "");
  if (![44, 47, 48].includes(digitos.length)) {
    return {
      resposta: {
        ok: false,
        motivo: "linha_invalida",
        mensagem: `A linha tem ${digitos.length} números. Boletos têm 47 números e guias de arrecadação têm 48. Confira e digite de novo.`,
      },
      diag,
    };
  }
  const codigos: CodigoEncontrado[] = [{ fonte: "usuario", digitos, resultado: validarCodigo(digitos, hoje) }];
  return concluir({ red: redigir(""), ocr: { ...OCR_VAZIO("nenhum"), confianca: 1 }, codigos, temPix: false }, llm, hoje, opcoes, diag, Date.now());
}

async function concluir(
  doc: Pick<ParsedDocument, "red" | "ocr" | "codigos" | "temPix">,
  llm: ClienteLLM,
  hoje: string,
  opcoes: OpcoesAnalise,
  diag: Diagnostico,
  t0: number,
): Promise<{ resposta: RespostaAnalisar; diag: Diagnostico }> {
  const { red } = doc;
  const motivoFallback = () => (red.seguro ? (llm.fallback?.() ?? null) : "privacidade");
  diag.codigos = doc.codigos.map((c) => ({ fonte: c.fonte, valido: c.resultado.valido }));
  const cfg = config();
  const base = opcoes.base ?? carregarBase();
  const ctx: ParsedDocument = {
    ...doc,
    hoje,
    base,
    prazoFinal: opcoes.prazoFinal,
    combinado: opcoes.combinado ?? cfg.LLM_CLASSIFY_AND_EXTRACT_TOGETHER,
  };
  // o "LLM" de LLM_PROVIDER=none é o próprio conjunto de regras: não há o que complementar
  const servicos = { llm, temProvedor: red.seguro && llm.nome !== "heuristico" };
  const plugins = pluginsHabilitados(cfg);

  // classificação por SINAIS (texto e códigos) e extração pelo plugin
  let escolhido: PluginQualquer | null = null;
  let res: ResultadoExtracao<unknown> | null = null;
  try {
    for (const c of classificarPorSinais(red.texto, plugins, doc.codigos)) {
      diag.etapaFinal = "extract";
      res = await c.plugin.extract(ctx, servicos);
      if (res.reconhecido) {
        escolhido = c.plugin;
        break;
      }
    }
    // nenhum sinal casou: o LLM decide (ambíguo), plugin a plugin
    if (!escolhido && servicos.temProvedor) {
      for (const p of plugins) {
        if (!p.extractWithoutSignals) continue;
        res = await p.extractWithoutSignals(ctx, servicos);
        if (res.reconhecido) {
          escolhido = p;
          break;
        }
        if (res.tipo === "ilegivel") break;
      }
    }
    // ninguém reconheceu (e não é ilegível): plugin genérico (CINZA), se estiver habilitado
    const generico = plugins.find((p) => p.id === ID_GENERICO);
    if (!escolhido && res?.tipo !== "ilegivel" && generico) {
      diag.classificacao = res ? { tipo: res.tipo, motivo: res.motivo } : { tipo: "outro", motivo: "nenhum sinal de tipo conhecido" };
      diag.etapaFinal = "extract";
      const r = await generico.extract(ctx, servicos);
      if (r.reconhecido) {
        escolhido = generico;
        res = { ...r, tipo: r.tipo, motivo: r.motivo };
      }
    }
  } catch (e) {
    return { resposta: erroLLM(e, diag.etapaFinal === "extract" ? "extract" : "classify"), diag };
  }
  if (escolhido?.id !== ID_GENERICO) diag.classificacao = res ? { tipo: res.tipo, motivo: res.motivo } : { tipo: "outro", motivo: "nenhum sinal de tipo conhecido" };
  diag.origemCampos = res?.origemCampos ?? {};
  diag.fallback = motivoFallback();
  if (res?.tipo === "ilegivel") return { resposta: respostaIlegivel(), diag };
  if (!escolhido || !res?.dados) {
    logEvento("classify", "nao_suportado");
    return {
      resposta: {
        ok: false,
        motivo: "nao_suportado",
        mensagem:
          "O Entendi ainda não explica este tipo de documento. Por enquanto, ele explica notificações de multa de trânsito, boletos e guias de pagamento.",
      },
      diag,
    };
  }
  diag.plugin = escolhido.id;

  // validate (achados verificáveis, como fatos)
  diag.etapaFinal = "validate";
  const achados: Finding[] = escolhido.validate(res.dados, ctx);
  diag.etapaFinal = "ok";
  diag.fallback = motivoFallback();

  if (escolhido.id === "multa_transito") {
    const alertas = achados.filter((f) => f.base_ids).map((f) => ({ codigo: f.code, mensagem: f.message, base_ids: f.base_ids ?? [] }));
    const dados = res.dados as { tipo: "notificacao_autuacao" | "notificacao_penalidade"; campos: CamposNormalizados };
    const pendentes = Object.values(dados.campos).filter((c) => c.status !== "ok").length;
    logEvento("validate", "concluido", { pendentes, alertas: alertas.length, ms: Date.now() - t0 });
    return {
      resposta: {
        ok: true,
        fluxo: "multa",
        plugin: escolhido.id,
        risco: escolhido.risk,
        campos: dados.campos,
        alertas,
        tipo: dados.tipo,
        aviso_llm: avisoDeFallback(diag.fallback),
      },
      diag,
    };
  }

  const dados = res.dados as DadosDocumento;
  logEvento("validate", "concluido", { achados: achados.length, ms: Date.now() - t0 });
  const usouLLM = Object.values(res.origemCampos).includes("llm");
  const aviso = usouLLM || dados.resumo ? avisoDeFallback(diag.fallback) : null;
  // genérico: não há o que confirmar; o resultado já vai pronto
  const resultado: ResultadoDocumento | undefined = dados.resumo
    ? (() => {
        const fontes = fontesDe(base, dados.resumo.afirmacoes.filter((a) => a.tipo === "base").map((a) => a.ref));
        return {
          ok: true,
          fluxo: "documento",
          plugin: escolhido.id,
          risco: escolhido.risk,
          selo: DESCRICAO_RISCO[escolhido.risk],
          hoje,
          tipo: dados.tipo,
          descricao_tipo: dados.descricao_tipo,
          campos: {},
          achados: [],
          afirmacoes: dados.resumo.afirmacoes,
          afirmacoes_omitidas: dados.resumo.omitidas,
          fontes,
          revisao_pendente: fontes.some((f) => f.revisao_humana !== "aprovada"),
          tem_pix: false,
          aviso_llm: aviso,
        };
      })()
    : undefined;
  return {
    resposta: {
      ok: true,
      fluxo: "documento",
      plugin: escolhido.id,
      risco: escolhido.risk,
      selo: DESCRICAO_RISCO[escolhido.risk],
      tipo: dados.tipo,
      descricao_tipo: dados.descricao_tipo,
      campos: dados.campos,
      achados: achados.map(paraAchado),
      tem_pix: dados.tem_pix ?? false,
      aviso_llm: aviso,
      ...(resultado ? { resultado } : {}),
    },
    diag,
  };
}

export const paraAchado = (f: Finding): Achado => ({ codigo: f.code, severidade: f.severity, mensagem: f.message, campos: f.fieldRefs, base_ids: f.base_ids ?? [] });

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

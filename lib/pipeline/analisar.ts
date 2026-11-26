import { config } from "@/lib/config";
import { carregarBase, type Base } from "@/lib/knowledge/base";
import { avisoDeFallback, ErroLLM, type ClienteLLM, type MotivoFallback } from "@/lib/llm";
import { logEvento } from "@/lib/log";
import { classificarPorSinais, pluginsHabilitados, type PluginQualquer } from "@/lib/plugins/registro";
import type { ParsedDocument, ResultadoExtracao } from "@/lib/plugins/tipos";
import type { CamposNormalizados, RespostaAnalisar } from "@/lib/schemas";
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
  etapaFinal: string;
}

const LETRAS_MINIMAS = 40;
const CONFIANCA_OCR_MINIMA = 0.3;

/**
 * Pipeline até a tela de confirmação (seção 9):
 * ingest → OCR local → redação de PII → classificação por SINAIS (regras) → plugin.extract (regras
 * primeiro; LLM só para o que falta) → plugin.validate. Se nenhum sinal casar, cada plugin pode tentar
 * reconhecer o documento com o LLM. Só texto JÁ mascarado vai ao LLM; nada é gravado.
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
  const motivoFallback = () => (red.seguro ? (llm.fallback?.() ?? null) : "privacidade");

  // 4. pré-checagem determinística de legibilidade (sem gastar cota)
  diag.etapaFinal = "classify";
  const letras = red.texto.replace(/[^A-Za-zÀ-ú]/g, "").length;
  if (letras < LETRAS_MINIMAS || ocr.confianca < CONFIANCA_OCR_MINIMA) {
    diag.classificacao = { tipo: "ilegivel", motivo: "pré-checagem" };
    logEvento("classify", "ilegivel_pre_checagem", { letras });
    return { resposta: respostaIlegivel(), diag };
  }

  const cfg = config();
  const base = opcoes.base ?? carregarBase();
  const ctx: ParsedDocument = {
    red,
    ocr,
    hoje,
    base,
    prazoFinal: opcoes.prazoFinal,
    combinado: opcoes.combinado ?? cfg.LLM_CLASSIFY_AND_EXTRACT_TOGETHER,
  };
  // o "LLM" de LLM_PROVIDER=none é o próprio conjunto de regras: não há o que complementar
  const servicos = { llm, temProvedor: red.seguro && llm.nome !== "heuristico" };
  const plugins = pluginsHabilitados(cfg);

  // 5. classificação por SINAIS (regras) e extração pelo plugin
  let escolhido: PluginQualquer | null = null;
  let res: ResultadoExtracao<unknown> | null = null;
  try {
    for (const c of classificarPorSinais(red.texto, plugins)) {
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
  } catch (e) {
    return { resposta: erroLLM(e, diag.etapaFinal === "extract" ? "extract" : "classify"), diag };
  }
  diag.classificacao = res ? { tipo: res.tipo, motivo: res.motivo } : { tipo: "outro", motivo: "nenhum sinal de tipo conhecido" };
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
          "Este documento não parece ser uma notificação de multa de trânsito. Por enquanto, o Entendi só explica notificações de autuação e de penalidade.",
      },
      diag,
    };
  }
  diag.plugin = escolhido.id;

  // 6. validate (achados verificáveis, como fatos)
  diag.etapaFinal = "validate";
  const achados = escolhido.validate(res.dados, ctx);
  const alertas = achados.filter((f) => f.base_ids).map((f) => ({ codigo: f.code, mensagem: f.message, base_ids: f.base_ids ?? [] }));
  const dados = res.dados as { tipo: "notificacao_autuacao" | "notificacao_penalidade"; campos: CamposNormalizados };
  const pendentes = Object.values(dados.campos).filter((c) => c.status !== "ok").length;
  logEvento("validate", "concluido", { pendentes, alertas: alertas.length, ms: Date.now() - t0 });
  diag.etapaFinal = "ok";
  diag.fallback = motivoFallback();
  return {
    resposta: {
      ok: true,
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

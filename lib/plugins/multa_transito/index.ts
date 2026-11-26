/**
 * Plugin: notificação de multa de trânsito (autuação ou penalidade). Nível AMARELO: regras com base
 * curada; prazos calculados em código; explicação só com trechos verificados da base.
 *
 * Lógica movida de lib/pipeline/analisar.ts sem mudança de comportamento (checkpoint C).
 */
import { carregarBase, recuperarParaExplicacao, type Base } from "@/lib/knowledge/base";
import { explicarLocal, regrasLocais } from "@/lib/llm/heuristico";
import { normalizarExtracao, normalizarTexto, rebaixarPorQualidadeOCR, LIMIAR_CONFIANCA } from "@/lib/pipeline/extract";
import { calcularPrazos } from "@/lib/pipeline/deadlines";
import { desmascarar } from "@/lib/pipeline/redact";
import { alertasDeRegras, validarCampos } from "@/lib/pipeline/validate";
import {
  NOMES_CAMPOS,
  type CamposConfirmados,
  type CamposNormalizados,
  type ClassificacaoLLM,
  type ExtracaoLLM,
} from "@/lib/schemas";
import { z } from "zod";
import type { DocumentPlugin, Finding, ParsedDocument, ResultadoExtracao, ServicosPlugin } from "../tipos";

export type TipoNotificacao = "notificacao_autuacao" | "notificacao_penalidade";

export interface ExtracaoMulta {
  tipo: TipoNotificacao;
  campos: CamposNormalizados;
}

const EsquemaExtracaoMulta = z.custom<ExtracaoMulta>((v) => typeof v === "object" && v !== null && "campos" in v && "tipo" in v);

const ehNotificacao = (t: string): t is TipoNotificacao => t === "notificacao_autuacao" || t === "notificacao_penalidade";

/** Status dos campos depois da extração: qualidade do OCR, coerência com o título e validações. */
function finalizar(ctx: ParsedDocument, tipo: TipoNotificacao, campos: CamposNormalizados): CamposNormalizados {
  // tipo do documento: compara extração x classificação
  const tipoCls = tipo === "notificacao_penalidade" ? "penalidade" : "autuacao";
  const tc = campos.tipo_documento;
  if (tc.valor === null) {
    campos.tipo_documento = { valor: tipoCls, original: null, confianca: 0.6, trecho_origem: null, status: "baixa_confianca", motivos: ["Tipo deduzido pelo título do documento. Confira."] };
  } else if (tc.valor !== tipoCls) {
    tc.status = "inconsistente";
    tc.motivos.push("Há sinais dos dois tipos de notificação no documento. Confira o título.");
  } else if (tc.confianca < LIMIAR_CONFIANCA) {
    tc.status = "baixa_confianca";
  }
  const validados = validarCampos(campos, ctx.hoje);
  // valores reais para o próprio usuário conferir (os tokens só existem para o provedor)
  for (const nome of ["orgao_autuador", "descricao", "local"] as const) {
    const c = validados[nome];
    if (c.valor) c.valor = desmascarar(c.valor, ctx.red.mapa);
    if (c.original) c.original = desmascarar(c.original, ctx.red.mapa);
  }
  return validados;
}

const ajustarOCR = (ctx: ParsedDocument, c: CamposNormalizados) =>
  rebaixarPorQualidadeOCR(c, {
    confianca: ctx.ocr.confianca,
    linhasMascaradas: ctx.red.texto.split("\n"),
    confiancasLinhas: ctx.ocr.linhas.map((l) => l.confianca),
  });

/** Extração pelo LLM (texto mascarado) ou pelas regras locais, se a redação não for segura (fail-closed). */
function viaLLM(ctx: ParsedDocument, s: ServicosPlugin) {
  const red = ctx.red;
  return {
    classificarEExtrair: () => (red.seguro ? s.llm.classificarEExtrair(red.texto) : Promise.resolve(regrasLocais.classificarEExtrair(red.texto))),
    classificar: (): Promise<ClassificacaoLLM> => (red.seguro ? s.llm.classificar(red.texto) : Promise.resolve(regrasLocais.classificar(red.texto))),
    extrair: (): Promise<ExtracaoLLM> => (red.seguro ? s.llm.extrair(red.texto) : Promise.resolve(regrasLocais.extrair(red.texto))),
  };
}

export const pluginMulta: DocumentPlugin<ExtracaoMulta, CamposConfirmados> = {
  id: "multa_transito",
  name: "Notificação de multa de trânsito",
  risk: "amarelo",
  version: "1.0.0",
  classifySignals: [
    { id: "titulo_penalidade", padrao: /notificacao\s+(?:da|de)\s+(?:imposicao\s+(?:da|de)\s+)?penalidade/, peso: 3 },
    { id: "titulo_autuacao", padrao: /notificacao\s+(?:da|de)\s+autuacao|auto\s+de\s+infracao/, peso: 3 },
  ],
  extractSchema: EsquemaExtracaoMulta,

  /** REGRAS PRIMEIRO; o LLM só completa os campos vazios ou incertos. */
  async extract(ctx, s): Promise<ResultadoExtracao<ExtracaoMulta>> {
    const regras = regrasLocais.classificarEExtrair(ctx.red.texto);
    if (!ehNotificacao(regras.tipo) || !regras.campos) {
      return { reconhecido: false, tipo: regras.tipo, motivo: regras.motivo, dados: null, origemCampos: {} };
    }
    const origem: Record<string, "regras" | "llm"> = {};
    const dasRegras = ajustarOCR(ctx, normalizarExtracao(regras.campos, ctx.red.texto));
    for (const n of NOMES_CAMPOS) origem[n] = "regras";
    const precisam = NOMES_CAMPOS.filter((n) => dasRegras[n].status !== "ok");
    if (s.temProvedor && precisam.length > 0) {
      const doLLM = ajustarOCR(ctx, normalizarExtracao(await viaLLM(ctx, s).extrair(), ctx.red.texto));
      for (const n of precisam) {
        const l = doLLM[n];
        // o LLM vale quando é confiável ou pelo menos tão seguro quanto as regras (foto ruim rebaixa os dois)
        if (l.valor !== null && (l.status === "ok" || dasRegras[n].valor === null || l.confianca >= dasRegras[n].confianca)) {
          dasRegras[n] = l;
          origem[n] = "llm";
        }
      }
    }
    return { reconhecido: true, tipo: regras.tipo, motivo: regras.motivo, dados: { tipo: regras.tipo, campos: finalizar(ctx, regras.tipo, dasRegras) }, origemCampos: origem };
  },

  /** Nenhum sinal casou (carta sem rótulos, layout novo): o LLM decide se é uma notificação. */
  async extractWithoutSignals(ctx, s): Promise<ResultadoExtracao<ExtracaoMulta>> {
    const f = viaLLM(ctx, s);
    let cls: ClassificacaoLLM;
    let extraido: ExtracaoLLM | null = null;
    if (ctx.combinado) {
      const r = await f.classificarEExtrair();
      cls = { tipo: r.tipo, motivo: r.motivo };
      extraido = r.campos;
    } else {
      cls = await f.classificar();
    }
    if (!ehNotificacao(cls.tipo)) return { reconhecido: false, tipo: cls.tipo, motivo: cls.motivo, dados: null, origemCampos: {} };
    const campos = ajustarOCR(ctx, normalizarExtracao(extraido ?? (await f.extrair()), ctx.red.texto));
    const origem = Object.fromEntries(NOMES_CAMPOS.map((n) => [n, "llm" as const]));
    return { reconhecido: true, tipo: cls.tipo, motivo: cls.motivo, dados: { tipo: cls.tipo, campos: finalizar(ctx, cls.tipo, campos) }, origemCampos: origem };
  },

  validate(data, ctx): Finding[] {
    const achados: Finding[] = alertasDeRegras(provisorios(data.campos), ctx.base).map((a) => ({
      code: a.codigo,
      severity: "atencao",
      message: a.mensagem,
      fieldRefs: [],
      base_ids: a.base_ids,
    }));
    for (const n of NOMES_CAMPOS) {
      const c = data.campos[n];
      if (c.status === "inconsistente") {
        achados.push({ code: `campo_inconsistente_${n}`, severity: "atencao", message: c.motivos.join(" "), fieldRefs: [n] });
      }
    }
    return achados;
  },

  deadlines(data, kb, hoje) {
    return calcularPrazos(data, hoje, kb).prazos;
  },

  knowledgeQuery(data) {
    return { dominio: "transito", tipo_documento: data.tipo_documento, codigo: data.codigo_infracao };
  },

  explainConstraints: { secoes: ["o_que_e", "opcoes", "quando_buscar_ajuda"], maxPorSecao: 4 },

  renderTemplate(data, kb: Base = carregarBase()) {
    const trechos = recuperarParaExplicacao(kb, data.tipo_documento, data.codigo_infracao).map((e) => ({ id: e.id, titulo: e.titulo, texto: e.texto }));
    const tipo = data.tipo_documento === "penalidade" ? "notificação de penalidade" : "notificação de autuação";
    const ex = explicarLocal(tipo, trechos);
    return Object.entries(ex).flatMap(([secao, afs]) => afs.map((a) => ({ secao, texto: a.texto, base_ids: a.base_ids })));
  },

  evalFixtures: "eval/casos",
};

/** Valores provisórios (antes da confirmação) para as regras da base. */
export function provisorios(c: CamposNormalizados): CamposConfirmados {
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

/** Os sinais usam o texto normalizado (sem acento, minúsculo). */
export const textoParaSinais = (t: string) => normalizarTexto(t);

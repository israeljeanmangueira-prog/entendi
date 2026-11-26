/**
 * Plugin genérico (CINZA): destino de todo documento que nenhum plugin reconhece.
 * Resumo em linguagem simples; cada frase com o trecho LITERAL do documento que a sustenta (verificado em
 * código). Nunca cita lei, nunca calcula prazo, nunca recomenda. Selo de baixa confiabilidade.
 * Com LLM: só texto mascarado. Sem LLM (ou redação insegura): resumo determinístico (título, datas, valores).
 */
import { resumoLocal } from "@/lib/llm/heuristico";
import { desmascarar } from "@/lib/pipeline/redact";
import { verificarAfirmacaoTrecho, type MotivoRejeicaoTrecho } from "@/lib/pipeline/verifyClaims";
import type { AfirmacaoDocumento, ResumoLLM } from "@/lib/schemas";
import { z } from "zod";
import { afirmacoesDaBase, type DadosDocumento } from "../documento";
import type { DocumentPlugin, ParsedDocument, ServicosPlugin } from "../tipos";

const DESCRICAO_MOTIVO: Record<MotivoRejeicaoTrecho, string> = {
  texto_vazio: "frase vazia",
  trecho_ausente: "frase sem trecho do documento",
  trecho_nao_literal: "o trecho não aparece no documento palavra por palavra",
  numero_sem_fonte: "número ou data que não está no trecho citado",
  referencia_legal: "cita lei, artigo ou norma (proibido neste tipo de documento)",
  imperativo_proibido: "diz o que a pessoa deve fazer",
  julgamento: "julga o documento (errado, ilegal, indevido, golpe)",
};

export const MAX_AFIRMACOES_GENERICO = 8;

function verificar(r: ResumoLLM, doc: string) {
  const aceitas: ResumoLLM["afirmacoes"] = [];
  const rejeicoes: { indice: number; motivo: MotivoRejeicaoTrecho }[] = [];
  r.afirmacoes.slice(0, MAX_AFIRMACOES_GENERICO).forEach((a, i) => {
    const m = verificarAfirmacaoTrecho(a, doc);
    if (m) rejeicoes.push({ indice: i, motivo: m });
    else aceitas.push(a);
  });
  return { aceitas, rejeicoes };
}

/** Resumo verificado: LLM (1 nova tentativa com o retorno do verificador) ou determinístico. */
export async function resumirDocumento(ctx: ParsedDocument, s: ServicosPlugin): Promise<{ aceitas: ResumoLLM["afirmacoes"]; omitidas: number; viaLLM: boolean }> {
  const doc = ctx.red.texto;
  if (s.temProvedor && ctx.red.seguro && s.llm.resumir) {
    let v = verificar(await s.llm.resumir(ctx.red.texto), doc);
    if (v.rejeicoes.length > 0) {
      const feedback = v.rejeicoes.map((r) => `- frase ${r.indice + 1}: ${DESCRICAO_MOTIVO[r.motivo]}`).join("\n");
      const v2 = verificar(await s.llm.resumir(ctx.red.texto, feedback), doc);
      if (v2.aceitas.length >= v.aceitas.length) v = v2;
    }
    if (v.aceitas.length > 0) return { aceitas: v.aceitas, omitidas: v.rejeicoes.length, viaLLM: true };
  }
  // sem LLM, redação insegura ou nada aprovado: só o que dá para apontar no texto, sem interpretar
  const local = verificar(resumoLocal(doc || ctx.ocr.texto), doc || ctx.ocr.texto);
  return { aceitas: local.aceitas, omitidas: 0, viaLLM: false };
}

const EsquemaDados = z.custom<DadosDocumento>((v) => typeof v === "object" && v !== null && "campos" in v);

export const pluginGenerico: DocumentPlugin<DadosDocumento, Record<string, string | null>> = {
  id: "generico",
  name: "Documento não reconhecido (resumo)",
  risk: "cinza",
  version: "1.0.0",
  // sem sinais: é o destino quando nenhum outro plugin reconhece o documento
  classifySignals: [],
  extractSchema: EsquemaDados,

  async extract(ctx, s) {
    const r = await resumirDocumento(ctx, s);
    // o usuário vê os dados reais do próprio documento (os marcadores só existem para o provedor)
    const afirmacoes: AfirmacaoDocumento[] = r.aceitas.map((a) => ({
      texto: desmascarar(a.texto, ctx.red.mapa),
      tipo: "trecho",
      ref: desmascarar(a.trecho, ctx.red.mapa),
    }));
    afirmacoes.push(...afirmacoesDaBase(ctx.base, ["geral.orientacao.generico"]));
    return {
      reconhecido: true,
      tipo: "generico",
      motivo: "nenhum plugin reconheceu o documento",
      dados: { tipo: "generico", descricao_tipo: "Documento que o Entendi ainda não conhece", campos: {}, resumo: { afirmacoes, omitidas: r.omitidas } },
      origemCampos: r.viaLLM ? { resumo: "llm" } : { resumo: "regras" },
    };
  },

  validate: () => [],
  knowledgeQuery: () => ({ dominio: "geral", tipo_documento: "generico" }),
  explainConstraints: { secoes: ["afirmacoes"], maxPorSecao: MAX_AFIRMACOES_GENERICO },
  renderTemplate: () => [],
  evalFixtures: "eval/generico",
};

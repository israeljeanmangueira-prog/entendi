import type { EntradaBase } from "@/lib/knowledge/base";
import type { Afirmacao, AfirmacaoLLM, Explicacao, ExplicacaoLLM } from "@/lib/schemas";

/**
 * Verificador pós-geração. Uma afirmação só passa se:
 *  1. cita pelo menos um id, e TODOS os ids existem entre os trechos recuperados para este caso;
 *  2. todo número que ela contém aparece nos trechos citados ou nos dados do caso (datas, valores, prazos);
 *  3. toda referência legal (art., lei, resolução, §, CTB...) aparece nos trechos citados;
 *  4. não manda o usuário pagar/recorrer nem recomenda uma opção.
 */

export type MotivoRejeicao =
  | "sem_id"
  | "id_invalido"
  | "numero_sem_fonte"
  | "referencia_legal_sem_fonte"
  | "imperativo_proibido"
  | "texto_vazio";

export interface Rejeicao {
  secao: keyof Explicacao;
  indice: number;
  motivo: MotivoRejeicao;
}

const RE_NUMERO = /\d+(?:[.,]\d+)*/g;

const PALAVRAS_NUMERO = [
  "dez", "onze", "doze", "treze", "quatorze", "catorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove",
  "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa", "cem", "cento", "mil",
];

const RE_REF_LEGAL =
  /\b(art(?:igo)?s?\.?\s*\d+[\w-]*|lei\s*(?:n[ºo°.]*\s*)?[\d.]+|resolu[cç][aã]o|portaria|decreto|inciso|par[aá]grafo|ctb|contran|senatran|denatran|c[oó]digo\s+de\s+tr[aâ]nsito)|§/gi;

const RE_PROIBIDO = [
  /\bvoc[eê]\s+(?:deve|precisa|tem\s+que|tem\s+de|deveria)\s+(?:\w+\s+){0,2}(?:pagar|recorrer|apresentar|contestar|indicar|entrar)/i,
  /\b(?:pague|recorra|conteste|n[aã]o\s+pague|n[aã]o\s+recorra)\b/i,
  /\b(?:recomendo|recomendamos|aconselho|aconselhamos|sugiro|sugerimos)\b/i,
  // sem \b no fim: em JS, \b não trata letras acentuadas ("é") como caracteres de palavra
  /(?:\bo\s+melhor\s+(?:a\s+fazer\s+)?[eé](?=\s|$)|\bvale\s+mais\s+a\s+pena|\bcompensa\s+(?:mais\s+)?(?:pagar|recorrer))/i,
];

const normNum = (s: string) => s.replace(/[.,]/g, "").replace(/^0+(?=\d)/, "");

function semAcento(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Datas são conferidas INTEIRAS: senão "10/11/2026" passaria por ter 10, 11 e 2026 em outras datas do caso. */
const RE_DATA = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/g;
const chaveData = (d: string, m: string, a: string) =>
  `data:${d.padStart(2, "0")}/${m.padStart(2, "0")}/${a.length === 2 ? `20${a}` : a}`;

export function numerosDe(texto: string): Set<string> {
  const datas = [...texto.matchAll(RE_DATA)].map((x) => chaveData(x[1], x[2], x[3]));
  const numeros = (texto.match(RE_NUMERO) ?? []).flatMap((n) => [normNum(n), ...n.split(/[.,]/).map(normNum)]);
  return new Set([...datas, ...numeros]);
}

export function verificarAfirmacao(
  a: AfirmacaoLLM,
  recuperadas: Map<string, EntradaBase>,
  numerosDoCaso: Set<string>,
): MotivoRejeicao | null {
  const texto = a.texto.trim();
  if (!texto) return "texto_vazio";
  if (a.base_ids.length === 0) return "sem_id";
  const citadas: EntradaBase[] = [];
  for (const id of a.base_ids) {
    const e = recuperadas.get(id);
    if (!e) return "id_invalido";
    citadas.push(e);
  }
  for (const re of RE_PROIBIDO) if (re.test(texto)) return "imperativo_proibido";

  const fonteTexto = citadas.map((e) => `${e.titulo}\n${e.texto}\n${e.fonte.trecho_referencia ?? ""}`).join("\n");
  const numerosFonte = numerosDe(fonteTexto);
  for (const x of texto.matchAll(RE_DATA)) {
    const k = chaveData(x[1], x[2], x[3]);
    if (!numerosFonte.has(k) && !numerosDoCaso.has(k)) return "numero_sem_fonte";
  }
  for (const n of texto.match(RE_NUMERO) ?? []) {
    const k = normNum(n);
    if (!numerosFonte.has(k) && !numerosDoCaso.has(k)) return "numero_sem_fonte";
  }
  const fonteSemAcento = semAcento(fonteTexto);
  for (const p of PALAVRAS_NUMERO) {
    const re = new RegExp(`\\b${p}\\b`, "i");
    if (re.test(semAcento(texto)) && !re.test(fonteSemAcento)) return "numero_sem_fonte";
  }
  const refs = texto.match(RE_REF_LEGAL) ?? [];
  const refsFonte = semAcento(citadas.map((e) => `${e.fonte.trecho_referencia ?? ""} ${e.texto}`).join(" ")).replace(/[\s.]+/g, "");
  for (const r of refs) {
    const k = semAcento(r).replace(/[\s.]+/g, "").replace(/^artigos?/, "art").replace(/^arts/, "art");
    if (!refsFonte.includes(k)) return "referencia_legal_sem_fonte";
  }
  return null;
}

export interface ResultadoVerificacao {
  explicacao: Explicacao;
  rejeicoes: Rejeicao[];
}

export function verificarExplicacao(
  ex: ExplicacaoLLM,
  recuperadas: EntradaBase[],
  numerosDoCaso: Set<string>,
): ResultadoVerificacao {
  const mapa = new Map(recuperadas.map((e) => [e.id, e]));
  const rejeicoes: Rejeicao[] = [];
  const saida: Explicacao = { o_que_e: [], opcoes: [], quando_buscar_ajuda: [] };
  for (const secao of ["o_que_e", "opcoes", "quando_buscar_ajuda"] as const) {
    ex[secao].forEach((a, indice) => {
      const motivo = verificarAfirmacao(a, mapa, numerosDoCaso);
      if (motivo) rejeicoes.push({ secao, indice, motivo });
      else saida[secao].push({ texto: a.texto.trim(), base_ids: [...new Set(a.base_ids)] } satisfies Afirmacao);
    });
  }
  return { explicacao: saida, rejeicoes };
}

/* ------------------------------------------------------------------ */
/* CINZA (plugin genérico): cada afirmação precisa de um trecho LITERAL */
/* ------------------------------------------------------------------ */

export type MotivoRejeicaoTrecho = "texto_vazio" | "trecho_ausente" | "trecho_nao_literal" | "numero_sem_fonte" | "referencia_legal" | "imperativo_proibido" | "julgamento";

/** No CINZA também não pode julgar o documento (seção 11): "está errado", "ilegal", "indevido". */
const RE_JULGAMENTO = /\b(?:est[aá]\s+errad[oa]|ileg[aí]l|indevid[oa]s?|abusiv[oa]|fraudulent[oa]|golpe)\b/i;

const compacto = (s: string) => semAcento(s).replace(/\s+/g, " ").trim();

/**
 * Afirmação do resumo genérico. Passa só se: o trecho aparece LITERALMENTE no documento (ignorando espaços,
 * acentos e caixa); todo número/data do texto está no trecho; não cita lei/artigo/resolução (o CINZA nunca
 * cita norma); não manda fazer nada e não julga o documento.
 */
export function verificarAfirmacaoTrecho(a: { texto: string; trecho: string }, documento: string): MotivoRejeicaoTrecho | null {
  const texto = a.texto.trim();
  if (!texto) return "texto_vazio";
  const trecho = a.trecho.trim();
  if (trecho.length < 3) return "trecho_ausente";
  if (!compacto(documento).includes(compacto(trecho))) return "trecho_nao_literal";
  for (const re of RE_PROIBIDO) if (re.test(texto)) return "imperativo_proibido";
  if (RE_JULGAMENTO.test(texto)) return "julgamento";
  if ((texto.match(RE_REF_LEGAL) ?? []).length > 0) return "referencia_legal";
  const nums = numerosDe(trecho);
  for (const x of texto.matchAll(RE_DATA)) if (!nums.has(chaveData(x[1], x[2], x[3]))) return "numero_sem_fonte";
  for (const n of texto.match(RE_NUMERO) ?? []) if (!nums.has(normNum(n))) return "numero_sem_fonte";
  const trechoSemAcento = semAcento(trecho);
  for (const p of PALAVRAS_NUMERO) {
    const re = new RegExp(`\b${p}\b`, "i");
    if (re.test(semAcento(texto)) && !re.test(trechoSemAcento)) return "numero_sem_fonte";
  }
  return null;
}

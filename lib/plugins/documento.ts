/**
 * Peças comuns dos plugins de "documento" (boleto, guia, genérico): campos com rótulo, origem e formato;
 * confirmação pelo usuário; explicação no formato da seção 11: afirmacoes[{ texto, tipo, ref }].
 *
 * tipo da afirmação → ref:
 *  - campo:   nome do campo confirmado (o texto só repete o valor do campo)
 *  - calculo: nome do campo calculado em código (data do fator, dígito verificador…)
 *  - base:    id de entrada UTILIZÁVEL da base curada (o texto é o da base)
 *  - trecho:  só no CINZA: trecho LITERAL do documento que sustenta a frase
 */
import { formatarBR } from "@/lib/calendar/datas";
import { entradaVerificada, type Base } from "@/lib/knowledge/base";
import { formatarReais } from "@/lib/pipeline/validadores";
import type { CampoDocumento, AfirmacaoDocumento, FonteUsada } from "@/lib/schemas";
import type { Finding } from "./tipos";

export type { CampoDocumento, AfirmacaoDocumento };

export interface DadosDocumento {
  /** subtipo (ex.: "boleto", "guia_darf") e descrição curta para a tela */
  tipo: string;
  descricao_tipo: string;
  campos: Record<string, CampoDocumento>;
  /** só para o plugin genérico: resumo pronto (não há confirmação) */
  resumo?: { afirmacoes: AfirmacaoDocumento[]; omitidas: number };
  tem_pix?: boolean;
}

/** O que o usuário confirma: só os campos editáveis, como texto (datas ISO, valores em centavos). */
export type CamposDocumentoConfirmados = Record<string, string | null>;

export function campo(
  rotulo: string,
  formato: CampoDocumento["formato"],
  fonte: CampoDocumento["fonte"],
  valor: string | null,
  opcoes: Partial<Pick<CampoDocumento, "confianca" | "trecho_origem" | "status" | "motivos" | "editavel" | "original">> = {},
): CampoDocumento {
  const confianca = opcoes.confianca ?? (fonte === "codigo" ? 1 : 0.7);
  return {
    rotulo,
    formato,
    fonte,
    valor,
    original: opcoes.original ?? valor,
    confianca,
    trecho_origem: opcoes.trecho_origem ?? null,
    status: opcoes.status ?? (valor === null ? "ausente" : confianca >= 0.8 ? "ok" : "baixa_confianca"),
    motivos: opcoes.motivos ?? [],
    editavel: opcoes.editavel ?? fonte !== "codigo",
  };
}

/** Valor do campo para exibir em frase (data em dd/mm/aaaa, valor em reais). */
export function exibir(formato: CampoDocumento["formato"], v: string | null): string | null {
  if (v === null || v === "") return null;
  if (formato === "data") return formatarBR(v);
  if (formato === "centavos") return formatarReais(Number(v));
  return v;
}

/** Afirmações das entradas da base (só utilizáveis), na ordem pedida, sem repetir. */
export function afirmacoesDaBase(base: Base, ids: string[]): AfirmacaoDocumento[] {
  const vistos = new Set<string>();
  const out: AfirmacaoDocumento[] = [];
  for (const id of ids) {
    const e = entradaVerificada(base, id);
    if (!e || vistos.has(e.id)) continue;
    vistos.add(e.id);
    out.push({ texto: e.texto, tipo: "base", ref: e.id });
  }
  return out;
}

/** Achados viram afirmações sustentadas pelas entradas de orientação citadas. */
export function idsDosAchados(achados: Finding[]): string[] {
  return achados.flatMap((a) => a.base_ids ?? []);
}

export function fontesDe(base: Base, ids: string[]): FonteUsada[] {
  const out: FonteUsada[] = [];
  for (const id of new Set(ids)) {
    const e = entradaVerificada(base, id);
    if (!e || out.some((f) => f.id === e.id)) continue;
    out.push({
      id: e.id,
      titulo: e.titulo,
      referencia: e.fonte.trecho_referencia,
      fonte: e.fonte.url ?? "interna",
      fonte_titulo: e.fonte.titulo,
      natureza: e.natureza,
      data_verificacao: e.data_verificacao,
      revisao_humana: e.revisao_humana,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Leitura de valores impressos (regras, sobre o texto mascarado)      */
/* ------------------------------------------------------------------ */

const DATA_BR = /(\d{2})\s*[/.-]\s*(\d{2})\s*[/.-]\s*(\d{4})/;
const VALOR_BR = /(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2})\b/;

/** Primeiro valor após um rótulo, na mesma linha ou na seguinte. */
export function aposRotulo(texto: string, rotulo: RegExp, valor: RegExp): { bruto: string; trecho: string } | null {
  const linhas = texto.split("\n");
  for (let i = 0; i < linhas.length; i++) {
    const m = rotulo.exec(linhas[i]);
    if (!m) continue;
    const resto = linhas[i].slice(m.index + m[0].length);
    const v = valor.exec(resto) ?? (linhas[i + 1] ? valor.exec(linhas[i + 1]) : null);
    if (v) return { bruto: v[0], trecho: (v.input === resto ? linhas[i] : `${linhas[i]}\n${linhas[i + 1]}`).trim().slice(0, 160) };
  }
  return null;
}

export function dataImpressa(texto: string, rotulo: RegExp): { iso: string; trecho: string } | null {
  const r = aposRotulo(texto, rotulo, DATA_BR);
  if (!r) return null;
  const m = DATA_BR.exec(r.bruto)!;
  return { iso: `${m[3]}-${m[2]}-${m[1]}`, trecho: r.trecho };
}

export function valorImpresso(texto: string, rotulo: RegExp): { centavos: number; trecho: string } | null {
  const r = aposRotulo(texto, rotulo, VALOR_BR);
  if (!r) return null;
  const n = VALOR_BR.exec(r.bruto)![1];
  return { centavos: Math.round(Number(n.replace(/\./g, "").replace(",", ".")) * 100), trecho: r.trecho };
}

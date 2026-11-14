import { diaParaIso, isoParaDia } from "./datas";

/**
 * Feriados. A LISTA de datas fixas não é escrita aqui: ela vem das entradas
 * VERIFICADAS da base (knowledge/*.yaml, campo `dados.feriado_fixo` = "MM-DD").
 * Este módulo só faz a parte de calendário (que é matemática, não direito).
 */

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano). */
export function domingoDePascoa(ano: number): string {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/** Sexta-feira da Paixão = Páscoa - 2 dias. */
export function sextaFeiraDaPaixao(ano: number): string {
  return diaParaIso(isoParaDia(domingoDePascoa(ano)) - 2);
}

export interface RegrasFeriados {
  /** Feriados nacionais fixos no formato "MM-DD" (cada um com fonte verificada). */
  fixos: string[];
  /**
   * Sexta-feira da Paixão: pela Lei 9.093/1995 (art. 2º) é feriado religioso
   * declarado em LEI MUNICIPAL. Por isso é tratada como "provável", não como certa.
   */
  incluirSextaDaPaixaoComoProvavel: boolean;
}

export type TipoDia = "util" | "fim_de_semana" | "feriado_nacional" | "provavel_feriado";

export function classificarDia(iso: string, regras: RegrasFeriados): TipoDia {
  const dt = new Date(isoParaDia(iso) * 86_400_000);
  const dow = dt.getUTCDay();
  const mmdd = iso.slice(5);
  if (regras.fixos.includes(mmdd)) return "feriado_nacional";
  if (dow === 0 || dow === 6) return "fim_de_semana";
  if (regras.incluirSextaDaPaixaoComoProvavel && iso === sextaFeiraDaPaixao(dt.getUTCFullYear())) {
    return "provavel_feriado";
  }
  return "util";
}

/** Dia útil = não é fim de semana nem feriado nacional nem provável feriado (visão conservadora). */
export function ehDiaUtil(iso: string, regras: RegrasFeriados): boolean {
  return classificarDia(iso, regras) === "util";
}

/**
 * Conta dias úteis no intervalo (inicio, fim] — exclui o dia inicial, inclui o final.
 * Se fim < inicio, retorna número negativo (dias úteis já passados).
 */
export function contarDiasUteis(inicio: string, fim: string, regras: RegrasFeriados): number {
  const a = isoParaDia(inicio);
  const b = isoParaDia(fim);
  if (a === b) return 0;
  const passo = b > a ? 1 : -1;
  let n = 0;
  for (let d = a + passo; passo > 0 ? d <= b : d >= b; d += passo) {
    if (ehDiaUtil(diaParaIso(d), regras)) n += passo;
  }
  return n;
}

/** Próximo dia útil a partir de `iso` (inclusive). */
export function proximoDiaUtil(iso: string, regras: RegrasFeriados): string {
  const d = isoParaDia(iso);
  for (let i = 0; i < 30; i++) {
    const s = diaParaIso(d + i);
    if (ehDiaUtil(s, regras)) return s;
  }
  throw new Error("nenhum dia útil em 30 dias");
}

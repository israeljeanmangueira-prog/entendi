/**
 * Aritmética de datas SEM fuso horário: toda data é um dia civil (AAAA-MM-DD),
 * representado internamente como número de dias desde 1970-01-01 (UTC).
 */

export function isoParaDia(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new Error("data ISO inválida");
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(a, mes - 1, d);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== a || dt.getUTCMonth() !== mes - 1 || dt.getUTCDate() !== d) {
    throw new Error("data inexistente");
  }
  return Math.round(ms / 86_400_000);
}

export function diaParaIso(dia: number): string {
  const dt = new Date(dia * 86_400_000);
  const a = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${a}-${m}-${d}`;
}

export function dataValida(iso: string): boolean {
  try {
    isoParaDia(iso);
    return true;
  } catch {
    return false;
  }
}

export function somarDias(iso: string, n: number): string {
  return diaParaIso(isoParaDia(iso) + n);
}

/** b - a, em dias corridos. */
export function diferencaDias(a: string, b: string): number {
  return isoParaDia(b) - isoParaDia(a);
}

/** 0 = domingo ... 6 = sábado */
export function diaDaSemana(iso: string): number {
  return new Date(isoParaDia(iso) * 86_400_000).getUTCDay();
}

const NOMES_DIAS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
export function nomeDiaSemana(iso: string): string {
  return NOMES_DIAS[diaDaSemana(iso)];
}

export function formatarBR(iso: string): string {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

/** Converte "DD/MM/AAAA", "DD/MM/AA", "DD-MM-AAAA" ou "DD.MM.AAAA" para ISO. Retorna null se inválida. */
export function brParaIso(texto: string): string | null {
  const m = /(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{2,4})/.exec(texto);
  if (!m) return null;
  let ano = Number(m[3]);
  if (m[3].length === 2) ano += 2000;
  if (m[3].length === 3) return null;
  const iso = `${ano}-${String(Number(m[2])).padStart(2, "0")}-${String(Number(m[1])).padStart(2, "0")}`;
  return dataValida(iso) ? iso : null;
}

/** Data de hoje no fuso de Brasília (America/Sao_Paulo). */
export function hojeBrasil(agora: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
  return partes; // en-CA já formata AAAA-MM-DD
}

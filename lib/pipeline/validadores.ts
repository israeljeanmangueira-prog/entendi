/** Validadores de dígito verificador. São matemática pública, não conteúdo jurídico. */

const soDigitos = (s: string) => s.replace(/\D/g, "");

export function cpfValido(entrada: string): boolean {
  const c = soDigitos(entrada);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const n = c.split("").map(Number);
  for (const t of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < t; i++) soma += n[i] * (t + 1 - i);
    const dv = ((soma * 10) % 11) % 10;
    if (dv !== n[t]) return false;
  }
  return true;
}

export function cnpjValido(entrada: string): boolean {
  const c = soDigitos(entrada);
  if (c.length !== 14 || /^(\d)\1{13}$/.test(c)) return false;
  const n = c.split("").map(Number);
  const calc = (len: number) => {
    const pesos = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const soma = pesos.reduce((acc, p, i) => acc + p * n[i], 0);
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === n[12] && calc(13) === n[13];
}

/** Número de registro da CNH (11 dígitos), algoritmo usado pelos DETRANs. */
export function cnhValida(entrada: string): boolean {
  const c = soDigitos(entrada);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const n = c.split("").map(Number);
  let soma = 0;
  for (let i = 0, p = 9; i < 9; i++, p--) soma += n[i] * p;
  let dv1 = soma % 11;
  let desc = 0;
  if (dv1 >= 10) {
    dv1 = 0;
    desc = 2;
  }
  soma = 0;
  for (let i = 0, p = 1; i < 9; i++, p++) soma += n[i] * p;
  const r = soma % 11;
  let dv2 = r >= 10 ? 0 : r - desc;
  if (dv2 < 0) dv2 += 11;
  if (dv2 >= 10) dv2 = 0;
  return dv1 === n[9] && dv2 === n[10];
}

/** RENAVAM (11 dígitos). */
export function renavamValido(entrada: string): boolean {
  let c = soDigitos(entrada);
  if (c.length === 9) c = "00" + c;
  if (c.length !== 11) return false;
  const base = c.slice(0, 10).split("").reverse().map(Number);
  const pesos = [2, 3, 4, 5, 6, 7, 8, 9, 2, 3];
  const soma = base.reduce((acc, d, i) => acc + d * pesos[i], 0);
  let dv = 11 - (soma % 11);
  if (dv >= 10) dv = 0;
  return dv === Number(c[10]);
}

/** Placa antiga (ABC-1234) ou Mercosul (ABC1D23). */
export const REGEX_PLACA = /\b[A-Z]{3}[\s-]?\d[A-Z0-9]\d{2}\b/g;

export function placaValida(p: string): boolean {
  return /^[A-Z]{3}[\s-]?\d[A-Z0-9]\d{2}$/.test(p.toUpperCase());
}

/**
 * Formato do código de infração (enquadramento). Aceita "501-00", "5010-0", "50100", "745-50".
 * É só FORMATO: a existência do código depende da tabela oficial (a_verificar na base).
 */
export function codigoInfracaoFormatoValido(c: string): boolean {
  return /^\d{3}-?\d{2}$/.test(c.trim()) || /^\d{4}-?\d$/.test(c.trim());
}

/** Converte "R$ 1.234,56" / "195,23" / "195.23" em centavos. */
export function valorParaCentavos(texto: string): number | null {
  const m = /(\d{1,3}(?:[.\s]\d{3})*|\d+)(?:[,.](\d{2}))?/.exec(texto.replace(/R\$\s*/i, ""));
  if (!m) return null;
  const inteiro = Number(m[1].replace(/[.\s]/g, ""));
  const cent = m[2] ? Number(m[2]) : 0;
  if (!Number.isFinite(inteiro)) return null;
  return inteiro * 100 + cent;
}

export function formatarReais(centavos: number): string {
  return (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

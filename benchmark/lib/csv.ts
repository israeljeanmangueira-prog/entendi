/** CSV mínimo (aspas duplas, vírgula, quebras de linha dentro de aspas). Primeira linha = cabeçalho. */
export function lerCSV(entrada: string): Record<string, string>[] {
  // aceita o CSV como o Excel em português salva: separador ";" e marca BOM no início
  const texto = entrada.replace(/^﻿/, "");
  const primeira = texto.slice(0, texto.indexOf("\n") === -1 ? texto.length : texto.indexOf("\n"));
  const sep = (primeira.match(/;/g) ?? []).length > (primeira.match(/,/g) ?? []).length ? ";" : ",";
  const linhas: string[][] = [];
  let campo = "";
  let linha: string[] = [];
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) {
      linha.push(campo);
      campo = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campo);
      if (linha.some((x) => x !== "")) linhas.push(linha);
      linha = [];
      campo = "";
    } else campo += c;
  }
  if (campo || linha.length) {
    linha.push(campo);
    linhas.push(linha);
  }
  const [cab, ...resto] = linhas;
  return resto.map((l) => Object.fromEntries(cab.map((k, i) => [k, l[i] ?? ""])));
}

export const celula = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
export const linhaCSV = (vs: unknown[]) => vs.map(celula).join(",");

/**
 * Tabela de preços (config/pricing.json), validada com Zod. Os valores vêm das páginas oficiais,
 * com data e fonte da consulta. Preço desconhecido = null = custo "não estimado" (nunca inventado).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

const Preco = z.number().nonnegative().nullable();
const ModeloPreco = z.object({
  provedor: z.enum(["gemini", "anthropic"]),
  entrada: Preco,
  saida: Preco,
  faixas_por_tamanho_do_prompt: z.array(z.object({ acima_de_tokens: z.number().int().positive(), entrada: Preco, saida: Preco })).nullable(),
  vigencia: z.array(z.object({ a_partir_de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), entrada: Preco, saida: Preco })),
  plano_gratuito: z.string().nullable(),
  consultado_em: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  fonte: z.string().url().startsWith("https://"),
});
export const TabelaPrecos = z.object({
  _leia: z.string(),
  moeda: z.literal("USD"),
  unidade: z.literal("por 1M tokens"),
  modelos: z.record(z.string(), ModeloPreco),
});
export type TabelaPrecos = z.infer<typeof TabelaPrecos>;

export function carregarPrecos(arquivo = path.join(process.cwd(), "config", "pricing.json")): TabelaPrecos {
  return TabelaPrecos.parse(JSON.parse(readFileSync(arquivo, "utf8")));
}

/**
 * Custo estimado em USD de UMA chamada (cada chamada é cobrada pelo próprio tamanho de prompt).
 * Retorna null se o modelo não estiver na tabela ou o preço não estiver confirmado.
 */
export function custoDaChamada(
  tabela: TabelaPrecos,
  modelo: string,
  tokensEntrada: number,
  tokensSaida: number,
  data: string,
): number | null {
  const m = tabela.modelos[modelo];
  if (!m) return null;
  let entrada = m.entrada;
  let saida = m.saida;
  for (const v of [...m.vigencia].sort((a, b) => a.a_partir_de.localeCompare(b.a_partir_de))) {
    if (data >= v.a_partir_de) ({ entrada, saida } = v);
  }
  for (const f of [...(m.faixas_por_tamanho_do_prompt ?? [])].sort((a, b) => a.acima_de_tokens - b.acima_de_tokens)) {
    if (tokensEntrada > f.acima_de_tokens) ({ entrada, saida } = f);
  }
  if (entrada === null || saida === null) return null;
  return (tokensEntrada * entrada + tokensSaida * saida) / 1_000_000;
}

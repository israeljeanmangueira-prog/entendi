/**
 * Fábrica de provedores. ÚNICO ponto que escolhe o provedor a partir da configuração.
 * Limitadores, circuitos e cache são do processo; o uso (chamadas/tokens) é por requisição.
 */
import { config, type Config } from "@/lib/config";
import { transporteAnthropic } from "./anthropic";
import { transporteGemini } from "./gemini";
import { novoCompartilhado, type Compartilhado, type Transporte } from "./nucleo";
import { criarProvedor, provedorNenhum } from "./provedor";
import type { LLMProvider } from "./tipos";

let compartilhado: Compartilhado | null = null;
let transporte: Transporte | null = null;

/** Transporte do provedor configurado (exposto para o eval montar o próprio núcleo). */
export function transporteDe(cfg: Config): Transporte {
  if (cfg.LLM_PROVIDER === "none") throw new Error("LLM_PROVIDER=none não tem transporte");
  return cfg.LLM_PROVIDER === "gemini" ? transporteGemini(cfg.GEMINI_API_KEY ?? "") : transporteAnthropic(cfg);
}

/** Provedor para UMA requisição (um documento). */
export function provedorDaRequisicao(cfg: Config = config()): LLMProvider {
  if (typeof window !== "undefined") throw new Error("provedor de LLM não pode rodar no navegador");
  if (cfg.LLM_PROVIDER === "none") return provedorNenhum();
  compartilhado ??= novoCompartilhado(cfg);
  transporte ??= transporteDe(cfg);
  return criarProvedor({ cfg, transporte, compartilhado });
}

export { criarProvedor, provedorNenhum } from "./provedor";
export { novoCompartilhado } from "./nucleo";
export type { Categoria, LLMProvider, MaskedText, UsageSnapshot } from "./tipos";

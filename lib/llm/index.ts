import { config } from "@/lib/config";
import { comFallback } from "./comFallback";
import { clienteGeminiDoProcesso } from "./gemini";
import { criarClienteHeuristico } from "./heuristico";
import type { ClienteLLM } from "./tipos";

/**
 * Cliente para UMA requisição.
 * LLM_PROVIDER=gemini (padrão): Gemini com fallback determinístico.
 * LLM_PROVIDER=none (antigo "heuristico"): só regex/templates, sem rede.
 * LLM_PROVIDER=anthropic: ainda não ligado nesta etapa; usa o modo de regras.
 */
export function obterClienteLLM(): ClienteLLM {
  const p = config().LLM_PROVIDER;
  const heuristico = criarClienteHeuristico();
  return p === "gemini" ? comFallback(clienteGeminiDoProcesso(), heuristico) : heuristico;
}

export { avisoDeFallback } from "./comFallback";
export type { ClienteLLM, MotivoFallback } from "./tipos";
export { ErroLLM } from "./tipos";

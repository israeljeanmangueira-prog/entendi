import { comFallback } from "./comFallback";
import { clienteGeminiDoProcesso } from "./gemini";
import { criarClienteHeuristico } from "./heuristico";
import type { ClienteLLM } from "./tipos";

/**
 * Cliente para UMA requisição.
 * LLM_PROVIDER=gemini (padrão): Gemini com fallback determinístico.
 * LLM_PROVIDER=heuristico: só regex/templates, sem rede (testes, CI, eval variante B).
 */
export function obterClienteLLM(): ClienteLLM {
  const p = process.env.LLM_PROVIDER ?? "gemini";
  const heuristico = criarClienteHeuristico();
  return p === "heuristico" ? heuristico : comFallback(clienteGeminiDoProcesso(), heuristico);
}

export { avisoDeFallback } from "./comFallback";
export type { ClienteLLM, MotivoFallback } from "./tipos";
export { ErroLLM } from "./tipos";

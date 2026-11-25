import { config } from "@/lib/config";
import { provedorDaRequisicao } from "@/lib/providers";
import { clienteMulta } from "./clienteMulta";
import { comFallback } from "./comFallback";
import { criarClienteHeuristico } from "./heuristico";
import type { ClienteLLM } from "./tipos";

/**
 * Cliente para UMA requisição.
 * LLM_PROVIDER=gemini | anthropic: provedor com fallback determinístico (regex/templates).
 * LLM_PROVIDER=none (antigo "heuristico"): só regex/templates, sem rede.
 * `prazoFinal`: fim do orçamento de tempo do documento (epoch ms).
 */
export function obterClienteLLM(prazoFinal?: number): ClienteLLM {
  const heuristico = criarClienteHeuristico();
  if (config().LLM_PROVIDER === "none") return heuristico;
  return comFallback(clienteMulta(provedorDaRequisicao(), prazoFinal), heuristico);
}

export { avisoDeFallback } from "./comFallback";
export type { ClienteLLM, MotivoFallback } from "./tipos";
export { ErroLLM } from "./tipos";

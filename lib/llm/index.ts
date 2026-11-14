import { criarClienteAnthropic } from "./anthropic";
import { criarClienteHeuristico } from "./heuristico";
import type { ClienteLLM } from "./tipos";

/** LLM_PROVIDER=anthropic (padrão) | heuristico (sem rede: testes, CI, eval offline). */
export function obterClienteLLM(): ClienteLLM {
  const p = process.env.LLM_PROVIDER ?? "anthropic";
  return p === "heuristico" ? criarClienteHeuristico() : criarClienteAnthropic();
}

export type { ClienteLLM } from "./tipos";
export { ErroLLM } from "./tipos";

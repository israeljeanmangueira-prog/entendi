/**
 * Transporte Anthropic (SDK oficial @anthropic-ai/sdk, Messages API, sem estado no servidor).
 * Usado só se a empresa aprovar o site (provedor pago); até lá, coberto por testes com mocks.
 *
 * - Saída estruturada com `messages.parse` + `zodOutputFormat` (output_config.format); o núcleo
 *   ainda revalida com o mesmo Zod.
 * - Sem `temperature`: os modelos atuais rejeitam parâmetros de amostragem. Profundidade via `effort`.
 * - Repetições do SDK desligadas (maxRetries: 0): quem repete é o núcleo (limitador, circuito, prazo).
 * - `stop_reason: "refusal"` e `"max_tokens"` viram erro tratado (o pipeline cai nas regras).
 * - Fallback de recusa no servidor (beta) configurável por ANTHROPIC_REFUSAL_FALLBACK.
 * - Só texto já mascarado (MaskedText) é enviado. Retenção e uso de dados: ver docs (jurídico).
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { Config } from "@/lib/config";
import { ErroTimeout, type FalhaClassificada } from "@/lib/llm/resiliencia";
import type { RespostaTransporte, Transporte } from "./nucleo";

/** Cabeçalho beta do fallback de recusa no servidor (documentação da Anthropic, nov/2026). */
const BETA_FALLBACK = "server-side-fallback-2026-07-01";

export function classificarFalhaAnthropic(e: unknown): FalhaClassificada {
  if (e instanceof ErroTimeout || e instanceof Anthropic.APIConnectionError) {
    return { tipo: "transitoria", status: null, retryAfterMs: null };
  }
  if (e instanceof Anthropic.APIError) {
    const status = typeof e.status === "number" ? e.status : null;
    const ra = Number(e.headers?.get?.("retry-after"));
    const retryAfterMs = Number.isFinite(ra) && ra > 0 ? ra * 1000 : null;
    // 429 (limite), 529 (sobrecarga), 5xx e 408: repetir; 400/401/402/403/404: não
    if (status === null || status === 408 || status === 429 || status >= 500) return { tipo: "transitoria", status, retryAfterMs };
    return { tipo: "permanente", status, retryAfterMs };
  }
  return { tipo: "transitoria", status: null, retryAfterMs: null };
}

/** Cliente mínimo usado pelo transporte (permite injetar um falso nos testes). */
export interface ClienteAnthropicMinimo {
  messages: { parse: Anthropic["messages"]["parse"] };
  beta: { messages: { parse: Anthropic["beta"]["messages"]["parse"] } };
}

export function transporteAnthropic(cfg: Config, cliente?: ClienteAnthropicMinimo): Transporte {
  let c: ClienteAnthropicMinimo | null = cliente ?? null;
  return {
    id: "anthropic",
    classificarFalha: classificarFalhaAnthropic,
    async chamar(r): Promise<RespostaTransporte> {
      c ??= new Anthropic({ apiKey: cfg.ANTHROPIC_API_KEY, maxRetries: 0 });
      const effort = r.operacao.startsWith("explic") ? cfg.ANTHROPIC_EFFORT_EXPLAIN : cfg.ANTHROPIC_EFFORT;
      const base = {
        model: r.modelo,
        max_tokens: r.maxTokens,
        system: r.sistema,
        messages: [{ role: "user" as const, content: r.texto }],
      };
      const resp =
        cfg.ANTHROPIC_REFUSAL_FALLBACK === "default"
          ? await c.beta.messages.parse(
              { ...base, betas: [BETA_FALLBACK], fallbacks: "default", output_config: { format: betaZodOutputFormat(r.schema), effort } },
              { signal: r.signal },
            )
          : await c.messages.parse({ ...base, output_config: { format: zodOutputFormat(r.schema), effort } }, { signal: r.signal });
      const tokensEntrada =
        (resp.usage?.input_tokens ?? 0) + (resp.usage?.cache_read_input_tokens ?? 0) + (resp.usage?.cache_creation_input_tokens ?? 0);
      const tokensSaida = resp.usage?.output_tokens ?? 0;
      if (resp.stop_reason === "refusal") return { saida: undefined, parada: "recusa", tokensEntrada, tokensSaida };
      if (resp.stop_reason === "max_tokens") return { saida: undefined, parada: "max_tokens", tokensEntrada, tokensSaida };
      return { saida: resp.parsed_output ?? undefined, parada: "ok", tokensEntrada, tokensSaida };
    },
  };
}

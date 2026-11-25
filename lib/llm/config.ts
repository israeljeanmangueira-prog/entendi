/**
 * ADAPTADOR TEMPORÁRIO: expõe a configuração única (lib/config) no formato antigo do cliente Gemini.
 * Será removido quando a camada de provedor (lib/providers) substituir lib/llm.
 *
 * Plano gratuito: o Google pode usar o conteúdo enviado para melhorar seus produtos, e revisores
 * humanos podem lê-lo. Use SOMENTE documentos sintéticos ou autorizados (LLM_ENV=test).
 */
import { lerConfig } from "@/lib/config";

export interface ConfigGemini {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL_EXTRACT?: string;
  GEMINI_MODEL_EXPLAIN?: string;
  GEMINI_TIER: "free" | "paid";
  GEMINI_RPM: number;
  GEMINI_RPD: number;
  GEMINI_RPM_EXPLAIN?: number;
  GEMINI_RPD_EXPLAIN?: number;
  GEMINI_TIMEOUT_MS: number;
  GEMINI_MAX_TENTATIVAS: number;
  GEMINI_ESPERA_MAXIMA_MS: number;
  GEMINI_CIRCUITO_FALHAS: number;
  GEMINI_CIRCUITO_ABERTO_MS: number;
  GEMINI_MAX_CHARS_ENTRADA: number;
  GEMINI_CLASSIFICAR_E_EXTRAIR_JUNTOS: boolean;
  GEMINI_CACHE_ITENS: number;
  GEMINI_CACHE_TTL_MS: number;
}

export function lerConfigGemini(env: Record<string, string | undefined> = process.env): ConfigGemini {
  const c = lerConfig(env);
  return {
    GEMINI_API_KEY: c.GEMINI_API_KEY,
    GEMINI_MODEL_EXTRACT: c.LLM_MODEL_EXTRACT,
    GEMINI_MODEL_EXPLAIN: c.LLM_MODEL_EXPLAIN,
    GEMINI_TIER: c.LLM_PROVIDER_TIER,
    GEMINI_RPM: c.LLM_RATE_LIMIT_RPM,
    GEMINI_RPD: c.LLM_DAILY_BUDGET,
    GEMINI_RPM_EXPLAIN: c.LLM_RATE_LIMIT_RPM_EXPLAIN,
    GEMINI_RPD_EXPLAIN: c.LLM_DAILY_BUDGET_EXPLAIN,
    GEMINI_TIMEOUT_MS: c.LLM_TIMEOUT_MS,
    GEMINI_MAX_TENTATIVAS: c.LLM_MAX_ATTEMPTS,
    GEMINI_ESPERA_MAXIMA_MS: c.LLM_MAX_WAIT_MS,
    GEMINI_CIRCUITO_FALHAS: c.LLM_CIRCUIT_FAILURES,
    GEMINI_CIRCUITO_ABERTO_MS: c.LLM_CIRCUIT_OPEN_MS,
    GEMINI_MAX_CHARS_ENTRADA: c.LLM_MAX_INPUT_CHARS,
    GEMINI_CLASSIFICAR_E_EXTRAIR_JUNTOS: c.LLM_CLASSIFY_AND_EXTRACT_TOGETHER,
    GEMINI_CACHE_ITENS: c.LLM_CACHE_ITEMS,
    GEMINI_CACHE_TTL_MS: c.LLM_CACHE_TTL_MS,
  };
}

export const AVISO_PLANO_GRATUITO =
  "[Entendi] Plano gratuito: o Google pode usar o conteúdo enviado para melhorar " +
  "seus produtos, e revisores humanos podem lê-lo. Use SOMENTE documentos sintéticos (dados fictícios). " +
  "Para uso público real, migre para o plano pago (veja o README).";

let avisado = false;
/** Avisa uma vez por processo, fora dos testes. Nunca registra conteúdo do documento. */
export function avisarSePlanoGratuito(cfg: ConfigGemini): void {
  if (cfg.GEMINI_TIER !== "free" || avisado) return;
  avisado = true;
  if (process.env.NODE_ENV === "test" || process.env.ENTENDI_SILENT_LOG === "1") return;
  console.warn(AVISO_PLANO_GRATUITO);
}

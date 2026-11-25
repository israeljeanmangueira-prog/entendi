import { z } from "zod";

/**
 * Configuração do Gemini, lida SÓ no servidor.
 *
 * Nada de ID de modelo ou de limite fixo no código: os limites do plano gratuito mudam e
 * a documentação oficial não publica uma tabela fixa — eles aparecem por projeto em
 * https://aistudio.google.com/rate-limit. Os padrões abaixo são conservadores; ajuste-os
 * para o que o seu projeto mostra no AI Studio.
 */
const inteiro = (padrao: number) => z.coerce.number().int().positive().default(padrao);
const booleano = (padrao: boolean) =>
  z
    .enum(["true", "false", "1", "0"])
    .default(padrao ? "true" : "false")
    .transform((v) => v === "true" || v === "1");

export const ConfigGemini = z.object({
  GEMINI_API_KEY: z.string().trim().optional(),
  GEMINI_MODEL_EXTRACT: z.string().trim().optional(),
  GEMINI_MODEL_EXPLAIN: z.string().trim().optional(),
  /** free: o Google pode usar o conteúdo enviado para melhorar produtos (e revisores humanos podem lê-lo). */
  GEMINI_TIER: z.enum(["free", "paid"]).default("free"),
  /** Requisições por minuto ao modelo de extração (e ao de explicação, se for o mesmo modelo). */
  GEMINI_RPM: inteiro(5),
  /** Requisições por dia ao modelo de extração (o Google zera a cota à meia-noite do horário do Pacífico). */
  GEMINI_RPD: inteiro(100),
  /** Limites do modelo de explicação, se ele for diferente do de extração (padrão: os mesmos acima). */
  GEMINI_RPM_EXPLAIN: z.coerce.number().int().positive().optional(),
  GEMINI_RPD_EXPLAIN: z.coerce.number().int().positive().optional(),
  GEMINI_TIMEOUT_MS: inteiro(30_000),
  /** Tentativas no total (1 = sem repetir) para 429 por minuto, 408 e 5xx. */
  GEMINI_MAX_TENTATIVAS: inteiro(3),
  /** Espera máxima por uma vaga no limitador antes de desistir e usar o fallback. */
  GEMINI_ESPERA_MAXIMA_MS: inteiro(15_000),
  /** Falhas seguidas para abrir o circuito, e por quanto tempo ele fica aberto. */
  GEMINI_CIRCUITO_FALHAS: inteiro(4),
  GEMINI_CIRCUITO_ABERTO_MS: inteiro(60_000),
  /** Limite de caracteres do texto mascarado enviado ao Gemini. */
  GEMINI_MAX_CHARS_ENTRADA: inteiro(6_000),
  /** Classificar e extrair numa chamada só. Escolhido pela avaliação (eval/README.md). */
  GEMINI_CLASSIFICAR_E_EXTRAIR_JUNTOS: booleano(true),
  /** Itens e validade do cache em memória (chave = hash do texto JÁ mascarado). */
  GEMINI_CACHE_ITENS: inteiro(200),
  GEMINI_CACHE_TTL_MS: inteiro(60 * 60_000),
});
export type ConfigGemini = z.infer<typeof ConfigGemini>;

export function lerConfigGemini(env: Record<string, string | undefined> = process.env): ConfigGemini {
  // variáveis vazias no .env contam como "não definidas"
  const limpo = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v.trim() !== ""));
  return ConfigGemini.parse(limpo);
}

export const AVISO_PLANO_GRATUITO =
  "[Entendi] GEMINI_TIER=free: no plano gratuito o Google pode usar o conteúdo enviado para melhorar " +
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

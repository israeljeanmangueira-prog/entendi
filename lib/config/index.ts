/**
 * Configuração única do servidor, validada com Zod na INICIALIZAÇÃO (instrumentation.ts).
 *
 * - Nenhum ID de modelo, preço ou limite de cota fixo no código: tudo vem do ambiente
 *   (e os preços, de config/pricing.json, com data e fonte da consulta).
 * - Nomes antigos (GEMINI_*, ENTENDI_OCR_*) continuam aceitos por um ciclo, com aviso de obsoleto.
 * - Guarda de ambiente (seção 5.5): LLM_ENV=production só inicia com aprovação jurídica explícita
 *   (LEGAL_APPROVED=true) e provedor em plano pago. As questões contratuais NÃO são decididas aqui:
 *   o código só implementa a trava.
 */
import { z } from "zod";

const inteiro = (padrao: number) => z.coerce.number().int().positive().default(padrao);
const fracao = (padrao: number) => z.coerce.number().min(0).max(1).default(padrao);
const booleano = (padrao: boolean) =>
  z
    .enum(["true", "false", "1", "0"])
    .default(padrao ? "true" : "false")
    .transform((v) => v === "true" || v === "1");
const texto = z.string().trim().min(1).optional();

export const EsquemaConfig = z.object({
  /** gemini | anthropic | none (none = regex e templates, sem rede) */
  LLM_PROVIDER: z.enum(["gemini", "anthropic", "none"]).default("gemini"),
  /** test: só documentos sintéticos ou autorizados, com aviso visível | production: exige LEGAL_APPROVED */
  LLM_ENV: z.enum(["test", "production"]).default("test"),
  /** Plano do provedor. free = o provedor pode usar o conteúdo (ver README). */
  LLM_PROVIDER_TIER: z.enum(["free", "paid"]).default("free"),
  LEGAL_APPROVED: booleano(false),

  LLM_MODEL_CLASSIFY: texto,
  LLM_MODEL_EXTRACT: texto,
  LLM_MODEL_EXPLAIN: texto,
  GEMINI_API_KEY: texto,
  ANTHROPIC_API_KEY: texto,
  /** Esforço do modelo (Anthropic) para classificar/extrair e para explicar. */
  ANTHROPIC_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).default("low"),
  ANTHROPIC_EFFORT_EXPLAIN: z.enum(["low", "medium", "high", "xhigh", "max"]).default("medium"),
  /**
   * Fallback de recusa no servidor da Anthropic (refaz no mesmo provedor com outro modelo).
   * "default" = a Anthropic escolhe; "off" = desligado. Modelos sem suporte (ex.: Haiku 5.5): use off.
   */
  ANTHROPIC_REFUSAL_FALLBACK: z.enum(["default", "off"]).default("default"),

  /** Limites que o app se impõe, por modelo (classificação/extração). */
  LLM_RATE_LIMIT_RPM: inteiro(5),
  /** Orçamento diário de chamadas (zera à meia-noite do Pacífico no Gemini; ver provedor). */
  LLM_DAILY_BUDGET: inteiro(100),
  /** Limites do modelo de explicação, quando ele é outro modelo. */
  LLM_RATE_LIMIT_RPM_EXPLAIN: z.coerce.number().int().positive().optional(),
  LLM_DAILY_BUDGET_EXPLAIN: z.coerce.number().int().positive().optional(),

  LLM_TIMEOUT_MS: inteiro(30_000),
  LLM_MAX_ATTEMPTS: inteiro(3),
  /** Espera máxima por vaga no limitador (também limitada pelo orçamento do documento). */
  LLM_MAX_WAIT_MS: inteiro(15_000),
  LLM_CIRCUIT_FAILURES: inteiro(4),
  LLM_CIRCUIT_OPEN_MS: inteiro(60_000),
  LLM_MAX_INPUT_CHARS: inteiro(6_000),
  LLM_CACHE_ITEMS: inteiro(200),
  LLM_CACHE_TTL_MS: inteiro(60 * 60_000),
  /** Classificar e extrair numa chamada só (quando o LLM for usado para as duas coisas). */
  LLM_CLASSIFY_AND_EXTRACT_TOGETHER: booleano(true),

  /** Teto de tempo para analisar UM documento (OCR + LLM). Estourou: modo de regras com aviso. */
  DOC_TIME_BUDGET_MS: inteiro(30_000),
  MAX_UPLOAD_MB: inteiro(10),
  /** Rate limit por IP (requisições por minuto) nas rotas de API. */
  RATE_LIMIT_ANALYZE_RPM: inteiro(10),
  RATE_LIMIT_EXPLAIN_RPM: inteiro(30),
  MAX_PAGES: inteiro(4),
  /**
   * Confiança mínima da SONDAGEM rápida (OCR em OCR_PROBE_WIDTH px). Abaixo disso o app para cedo e pede
   * outra foto. Calibrado nos 36 casos sintéticos (2026-11-25): ilegíveis 0,19; pior foto legível 0,58.
   */
  OCR_MIN_CONFIDENCE: fracao(0.35),
  OCR_PROBE_WIDTH: inteiro(700),
  /** Sondagem que passa disso é tratada como ilegível (ilegíveis levam ~3 s; legíveis até ~1,5 s). */
  OCR_PROBE_TIMEOUT_MS: inteiro(8_000),
  OCR_STEP_TIMEOUT_MS: inteiro(45_000),
  OCR_VARIANTS_BUDGET_MS: inteiro(60_000),
  /** Avisa quando a verificação de uma entrada da base é mais antiga que isso. */
  KB_STALE_DAYS: inteiro(180),
  /** Envio de imagem ao LLM: desligado; imagens não podem ser mascaradas. Só com decisão do jurídico. */
  FEATURE_VISION_INPUT: booleano(false),
});
export type Config = z.infer<typeof EsquemaConfig> & {
  /** FEATURE_<PLUGIN>=true|false (lidos à parte para aceitar plugins novos sem mudar o schema). */
  features: Record<string, boolean>;
  /** Avisos de inicialização (nomes de variáveis obsoletas etc.). Nunca contém valores. */
  avisos: string[];
};

/** Nomes antigos → novos. Valem só quando o novo não está definido. */
export const ALIASES: Record<string, string[]> = {
  LLM_PROVIDER_TIER: ["GEMINI_TIER"],
  LLM_MODEL_CLASSIFY: ["GEMINI_MODEL_EXTRACT"],
  LLM_MODEL_EXTRACT: ["GEMINI_MODEL_EXTRACT"],
  LLM_MODEL_EXPLAIN: ["GEMINI_MODEL_EXPLAIN"],
  LLM_RATE_LIMIT_RPM: ["GEMINI_RPM"],
  LLM_DAILY_BUDGET: ["GEMINI_RPD"],
  LLM_RATE_LIMIT_RPM_EXPLAIN: ["GEMINI_RPM_EXPLAIN"],
  LLM_DAILY_BUDGET_EXPLAIN: ["GEMINI_RPD_EXPLAIN"],
  LLM_TIMEOUT_MS: ["GEMINI_TIMEOUT_MS"],
  LLM_MAX_ATTEMPTS: ["GEMINI_MAX_TENTATIVAS"],
  LLM_MAX_WAIT_MS: ["GEMINI_ESPERA_MAXIMA_MS"],
  LLM_CIRCUIT_FAILURES: ["GEMINI_CIRCUITO_FALHAS"],
  LLM_CIRCUIT_OPEN_MS: ["GEMINI_CIRCUITO_ABERTO_MS"],
  LLM_MAX_INPUT_CHARS: ["GEMINI_MAX_CHARS_ENTRADA"],
  LLM_CACHE_ITEMS: ["GEMINI_CACHE_ITENS"],
  LLM_CACHE_TTL_MS: ["GEMINI_CACHE_TTL_MS"],
  LLM_CLASSIFY_AND_EXTRACT_TOGETHER: ["GEMINI_CLASSIFICAR_E_EXTRAIR_JUNTOS"],
  OCR_STEP_TIMEOUT_MS: ["ENTENDI_OCR_TIMEOUT_MS"],
  OCR_VARIANTS_BUDGET_MS: ["ENTENDI_OCR_ORCAMENTO_MS"],
};

export class ErroConfiguracao extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroConfiguracao";
  }
}

/** Lê e valida. NÃO aplica a guarda de produção (ver validarAmbiente). */
export function lerConfig(env: Record<string, string | undefined> = process.env): Config {
  const avisos: string[] = [];
  // variáveis vazias contam como "não definidas"
  const def = (k: string) => {
    const v = env[k];
    return v !== undefined && v.trim() !== "" ? v : undefined;
  };
  const bruto: Record<string, string> = {};
  for (const chave of Object.keys(EsquemaConfig.shape)) {
    let v = def(chave);
    if (v === undefined) {
      for (const antigo of ALIASES[chave] ?? []) {
        const va = def(antigo);
        if (va !== undefined) {
          v = va;
          const aviso = `${antigo} está obsoleta; use ${chave}`;
          if (!avisos.includes(aviso)) avisos.push(aviso);
          break;
        }
      }
    }
    if (v !== undefined) bruto[chave] = v;
  }
  // valor antigo do provedor de regras
  if (bruto.LLM_PROVIDER === "heuristico") {
    bruto.LLM_PROVIDER = "none";
    avisos.push("LLM_PROVIDER=heuristico está obsoleto; use LLM_PROVIDER=none");
  }
  const r = EsquemaConfig.safeParse(bruto);
  if (!r.success) {
    const detalhes = r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new ErroConfiguracao(`Configuração inválida: ${detalhes}`);
  }
  const features: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(env)) {
    if (!k.startsWith("FEATURE_") || k === "FEATURE_VISION_INPUT" || v === undefined || v.trim() === "") continue;
    if (!/^(true|false|1|0)$/.test(v.trim())) throw new ErroConfiguracao(`Configuração inválida: ${k} deve ser true ou false`);
    features[k.slice("FEATURE_".length).toLowerCase()] = v.trim() === "true" || v.trim() === "1";
  }
  return { ...r.data, features, avisos };
}

/** Chave do provedor configurado (ou undefined para "none"). */
export function chaveDoProvedor(cfg: Config): string | undefined {
  if (cfg.LLM_PROVIDER === "gemini") return cfg.GEMINI_API_KEY;
  if (cfg.LLM_PROVIDER === "anthropic") return cfg.ANTHROPIC_API_KEY;
  return undefined;
}

/**
 * Guarda de ambiente. Lança ErroConfiguracao (o servidor NÃO deve iniciar) quando:
 * - LLM_ENV=production sem LEGAL_APPROVED=true;
 * - LLM_ENV=production com provedor em plano gratuito/teste;
 * - LLM_ENV=production sem chave ou sem modelo do provedor escolhido;
 * - FEATURE_VISION_INPUT=true em produção sem aprovação jurídica (coberto pelo primeiro item).
 * Em LLM_ENV=test tudo é permitido, mas o app exige a declaração de documento sintético/autorizado.
 */
export function validarAmbiente(cfg: Config): void {
  if (cfg.LLM_ENV !== "production") return;
  const faltas: string[] = [];
  if (!cfg.LEGAL_APPROVED) faltas.push("LEGAL_APPROVED=true (confirmação de que o jurídico aprovou o uso)");
  if (cfg.LLM_PROVIDER !== "none") {
    if (cfg.LLM_PROVIDER_TIER !== "paid") faltas.push("LLM_PROVIDER_TIER=paid (provedor em plano pago)");
    if (!chaveDoProvedor(cfg)) faltas.push(`a chave do provedor ${cfg.LLM_PROVIDER}`);
    if (!cfg.LLM_MODEL_EXTRACT) faltas.push("LLM_MODEL_EXTRACT");
  }
  if (faltas.length) {
    throw new ErroConfiguracao(
      `LLM_ENV=production recusado. Falta: ${faltas.join("; ")}. ` +
        "Para testes, use LLM_ENV=test (só documentos sintéticos ou autorizados).",
    );
  }
}

let cache: Config | null = null;
/** Configuração do processo (lida uma vez). Use lerConfig(env) em testes. */
export function config(): Config {
  if (!cache) cache = lerConfig();
  return cache;
}

export const AVISO_MODO_TESTE =
  "[Entendi] LLM_ENV=test: use SOMENTE documentos sintéticos ou de uso autorizado. " +
  "No plano gratuito, o provedor pode usar o conteúdo enviado para melhorar seus produtos.";

/** Chamada na inicialização do servidor. Falha cedo, com mensagem clara e sem valores de segredo. */
export function validarNaPartida(env: Record<string, string | undefined> = process.env): Config {
  const cfg = lerConfig(env);
  validarAmbiente(cfg);
  cache = cfg;
  if (process.env.NODE_ENV !== "test" && process.env.ENTENDI_SILENT_LOG !== "1") {
    for (const a of cfg.avisos) console.warn(`[Entendi] ${a}`);
    if (cfg.LLM_ENV === "test") console.warn(AVISO_MODO_TESTE);
    if (cfg.LLM_PROVIDER !== "none" && (!chaveDoProvedor(cfg) || !cfg.LLM_MODEL_EXTRACT)) {
      console.warn(`[Entendi] provedor ${cfg.LLM_PROVIDER} sem chave ou sem LLM_MODEL_EXTRACT: o app usará o modo de regras.`);
    }
  }
  return cfg;
}

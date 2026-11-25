import { describe, expect, it } from "vitest";
import { ErroConfiguracao, lerConfig, validarAmbiente, validarNaPartida } from "@/lib/config";

describe("configuração única", () => {
  it("padrões seguros: modo de teste, plano gratuito, sem aprovação jurídica, sem modelo fixo, visão desligada", () => {
    const c = lerConfig({});
    expect(c.LLM_ENV).toBe("test");
    expect(c.LLM_PROVIDER).toBe("gemini");
    expect(c.LLM_PROVIDER_TIER).toBe("free");
    expect(c.LEGAL_APPROVED).toBe(false);
    expect(c.LLM_MODEL_EXTRACT).toBeUndefined();
    expect(c.FEATURE_VISION_INPUT).toBe(false);
    expect(c.avisos).toEqual([]);
  });

  it("aceita os nomes antigos GEMINI_* e avisa (só o nome, nunca o valor)", () => {
    const c = lerConfig({ GEMINI_MODEL_EXTRACT: "modelo-x", GEMINI_RPD: "550", GEMINI_TIER: "paid", GEMINI_API_KEY: "segredo-123" });
    expect(c.LLM_MODEL_EXTRACT).toBe("modelo-x");
    expect(c.LLM_MODEL_CLASSIFY).toBe("modelo-x");
    expect(c.LLM_DAILY_BUDGET).toBe(550);
    expect(c.LLM_PROVIDER_TIER).toBe("paid");
    expect(c.avisos.join(" ")).toMatch(/GEMINI_RPD está obsoleta; use LLM_DAILY_BUDGET/);
    expect(c.avisos.join(" ")).not.toMatch(/segredo-123|modelo-x|550/);
  });

  it("o nome novo vence o antigo", () => {
    expect(lerConfig({ LLM_DAILY_BUDGET: "10", GEMINI_RPD: "550" }).LLM_DAILY_BUDGET).toBe(10);
  });

  it("LLM_PROVIDER=heuristico (antigo) vira none", () => {
    expect(lerConfig({ LLM_PROVIDER: "heuristico" }).LLM_PROVIDER).toBe("none");
  });

  it("falha cedo com mensagem clara em valor inválido", () => {
    expect(() => lerConfig({ LLM_ENV: "prod" })).toThrow(/Configuração inválida: LLM_ENV/);
    expect(() => lerConfig({ OCR_MIN_CONFIDENCE: "2" })).toThrow(ErroConfiguracao);
    expect(() => lerConfig({ FEATURE_BOLETO_BANCARIO: "talvez" })).toThrow(/FEATURE_BOLETO_BANCARIO/);
  });

  it("lê FEATURE_<PLUGIN> para plugins futuros", () => {
    expect(lerConfig({ FEATURE_BOLETO_BANCARIO: "true", FEATURE_GENERICO: "0" }).features).toEqual({ boleto_bancario: true, generico: false });
  });
});

describe("guarda de ambiente (seção 5.5)", () => {
  const prod = { LLM_ENV: "production", LLM_PROVIDER: "gemini", GEMINI_API_KEY: "k", LLM_MODEL_EXTRACT: "m" };

  it("test é sempre permitido", () => {
    expect(() => validarAmbiente(lerConfig({ LLM_ENV: "test" }))).not.toThrow();
  });
  it("production sem LEGAL_APPROVED é recusado", () => {
    expect(() => validarAmbiente(lerConfig({ ...prod, LLM_PROVIDER_TIER: "paid" }))).toThrow(/LEGAL_APPROVED=true/);
  });
  it("production com provedor em plano gratuito é recusado, mesmo com aprovação jurídica", () => {
    expect(() => validarAmbiente(lerConfig({ ...prod, LEGAL_APPROVED: "true" }))).toThrow(/LLM_PROVIDER_TIER=paid/);
  });
  it("production sem chave do provedor é recusado", () => {
    expect(() => validarAmbiente(lerConfig({ ...prod, GEMINI_API_KEY: "", LEGAL_APPROVED: "true", LLM_PROVIDER_TIER: "paid" }))).toThrow(/chave do provedor gemini/);
  });
  it("production com aprovação, plano pago, chave e modelo inicia", () => {
    expect(() => validarAmbiente(lerConfig({ ...prod, LEGAL_APPROVED: "true", LLM_PROVIDER_TIER: "paid" }))).not.toThrow();
  });
  it("production só com regras (sem provedor) exige apenas a aprovação jurídica", () => {
    expect(() => validarAmbiente(lerConfig({ LLM_ENV: "production", LLM_PROVIDER: "none", LEGAL_APPROVED: "true" }))).not.toThrow();
  });
  it("a mensagem de recusa não expõe segredos", () => {
    try {
      validarNaPartida({ ...prod, GEMINI_API_KEY: "segredo-xyz" });
      throw new Error("deveria recusar");
    } catch (e) {
      expect((e as Error).message).not.toContain("segredo-xyz");
    }
  });
});

describe("tabela de preços (config/pricing.json)", () => {
  it("é válida e toda entrada tem data de consulta e fonte oficial", async () => {
    const { carregarPrecos } = await import("@/lib/config/precos");
    const t = carregarPrecos();
    for (const m of Object.values(t.modelos)) {
      expect(m.consultado_em).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(m.fonte).toMatch(/^https:\/\/(aistudio\.google\.com|ai\.google\.dev|platform\.claude\.com|docs\.claude\.com|www\.anthropic\.com)\//);
    }
  });
  it("calcula custo com vigência por data e faixa por tamanho de prompt; desconhecido = null", async () => {
    const { carregarPrecos, custoDaChamada } = await import("@/lib/config/precos");
    const t = carregarPrecos();
    // 1M de entrada + 1M de saída
    expect(custoDaChamada(t, "gemini-3.8-flash", 1e6, 1e6, "2026-11-25")).toBeCloseTo(0.75 + 3.75);
    expect(custoDaChamada(t, "gemini-3.8-flash", 1e6, 1e6, "2027-01-01")).toBeCloseTo(1.5 + 7.5);
    expect(custoDaChamada(t, "claude-haiku-5-5", 1000, 1000, "2026-11-25")).toBeCloseTo((1000 * 0.1 + 1000 * 0.5) / 1e6);
    expect(custoDaChamada(t, "claude-haiku-5-5", 200_000, 1000, "2026-11-25")).toBeCloseTo((200_000 * 0.5 + 1000 * 2.5) / 1e6);
    expect(custoDaChamada(t, "modelo-que-nao-existe", 1, 1, "2026-11-25")).toBeNull();
  });
});

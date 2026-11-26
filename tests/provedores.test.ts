import { readFileSync } from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { lerConfig, type Config } from "@/lib/config";
import { carregarBase } from "@/lib/knowledge/base";
import { CacheMemoria } from "@/lib/llm/cache";
import { clienteMulta } from "@/lib/llm/clienteMulta";
import { avisoDeFallback, comFallback } from "@/lib/llm/comFallback";
import { criarClienteHeuristico } from "@/lib/llm/heuristico";
import { CircuitBreaker, LimitadorTaxa, atrasoBackoff, classificarFalha, diaDaCota, type Relogio } from "@/lib/llm/resiliencia";
import { ErroLLM } from "@/lib/llm/tipos";
import { ContadorUso } from "@/lib/llm/uso";
import { analisarDocumento } from "@/lib/pipeline/analisar";
import { explicarCaso } from "@/lib/pipeline/explicar";
import { redigir } from "@/lib/pipeline/redact";
import { classificarFalhaAnthropic, transporteAnthropic, type ClienteAnthropicMinimo } from "@/lib/providers/anthropic";
import { novoCompartilhado, type RequisicaoTransporte, type RespostaTransporte, type Transporte } from "@/lib/providers/nucleo";
import { criarProvedor, provedorNenhum } from "@/lib/providers/provedor";
import type { CamposConfirmados } from "@/lib/schemas";

/* ------------------------------ utilitários ------------------------------ */

/** Relógio falso: dormir só avança o tempo. */
function relogioFalso(inicio = Date.UTC(2026, 10, 25, 15, 0, 0)): Relogio & { dormidas: number[] } {
  let t = inicio;
  const dormidas: number[] = [];
  return {
    dormidas,
    agora: () => t,
    dormir: async (ms) => {
      dormidas.push(ms);
      t += ms;
    },
    aleatorio: () => 0.5,
  };
}

/** Erro no formato do ApiError do SDK do Gemini (status + corpo JSON na mensagem). */
class ErroApiFalso extends Error {
  constructor(
    public status: number,
    corpo = "",
  ) {
    super(`got status: ${status}. ${corpo}`);
  }
}
const corpo429Minuto =
  '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","details":[{"@type":"type.googleapis.com/google.rpc.QuotaFailure","violations":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel-FreeTier"}]},{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"7s"}]}}';
const corpo429Dia =
  '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","details":[{"@type":"type.googleapis.com/google.rpc.QuotaFailure","violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}';

/** Texto mascarado para os testes; falha se a redação não for segura (como o pipeline exige). */
const masc = (t: string) => {
  const r = redigir(t);
  if (!r.seguro) throw new Error(`redação insegura no teste: ${r.motivo}`);
  return r.texto;
};
const classificacaoOk = { tipo: "notificacao_autuacao", motivo: "título" };
const CATS = [
  { id: "notificacao_autuacao", descricao: "NA" },
  { id: "outro", descricao: "outro" },
];
const OPS = { sistema: "Classifique.", operacao: "classificar" };

function cfg(extra: Record<string, string> = {}): Config {
  return lerConfig({
    GEMINI_API_KEY: "chave-falsa",
    ANTHROPIC_API_KEY: "chave-falsa",
    LLM_MODEL_EXTRACT: "modelo-falso",
    LLM_RATE_LIMIT_RPM: "100",
    LLM_DAILY_BUDGET: "1000",
    LLM_MAX_ATTEMPTS: "3",
    LLM_TIMEOUT_MS: "1000",
    ...extra,
  });
}

/** Transporte roteirizado: cada chamada consome o próximo passo (erro, resposta ou "pendurar"). */
function roteiro(passos: (Partial<RespostaTransporte> | Error | "pendurar")[], classificar = classificarFalha) {
  const pedidos: RequisicaoTransporte[] = [];
  const transporte: Transporte = {
    id: "gemini",
    classificarFalha: classificar,
    chamar: async (r) => {
      pedidos.push(r);
      const p = passos.shift();
      if (p === undefined) throw new Error("roteiro acabou");
      if (p === "pendurar") return new Promise((_, rej) => r.signal.addEventListener("abort", () => rej(new Error("abortado"))));
      if (p instanceof Error) throw p;
      return { saida: undefined, parada: "ok", tokensEntrada: 10, tokensSaida: 5, ...p };
    },
  };
  return { transporte, pedidos };
}

function provedor(t: Transporte, extra: Record<string, string> = {}, rel = relogioFalso()) {
  const c = cfg(extra);
  return criarProvedor({ cfg: c, transporte: t, compartilhado: novoCompartilhado(c, rel), relogio: rel, usoGlobal: new ContadorUso() });
}

/* ------------------------------ resiliência ------------------------------ */

describe("classificação de erros", () => {
  it("Gemini: 429 por minuto é transitório e traz o retryDelay", () => {
    expect(classificarFalha(new ErroApiFalso(429, corpo429Minuto))).toEqual({ tipo: "transitoria", status: 429, retryAfterMs: 7000 });
  });
  it("Gemini: 429 de cota diária não é repetido", () => {
    expect(classificarFalha(new ErroApiFalso(429, corpo429Dia)).tipo).toBe("cota_diaria");
  });
  it("Gemini: 5xx, 408 e rede são transitórios; 400/401/402/403 são permanentes", () => {
    for (const s of [500, 503, 504, 408]) expect(classificarFalha(new ErroApiFalso(s)).tipo).toBe("transitoria");
    expect(classificarFalha(new TypeError("fetch failed")).tipo).toBe("transitoria");
    for (const s of [400, 401, 402, 403]) expect(classificarFalha(new ErroApiFalso(s)).tipo).toBe("permanente");
  });
  it("Anthropic: 429 com retry-after, 529 (sobrecarga), 5xx e timeout são transitórios; 400/401 não", () => {
    const h = new Headers({ "retry-after": "3" });
    expect(classificarFalhaAnthropic(new Anthropic.RateLimitError(429, {}, "limite", h))).toEqual({ tipo: "transitoria", status: 429, retryAfterMs: 3000 });
    expect(classificarFalhaAnthropic(new Anthropic.InternalServerError(529, {}, "overloaded", new Headers())).tipo).toBe("transitoria");
    expect(classificarFalhaAnthropic(new Anthropic.InternalServerError(500, {}, "erro", new Headers())).tipo).toBe("transitoria");
    expect(classificarFalhaAnthropic(new Anthropic.APIConnectionTimeoutError()).tipo).toBe("transitoria");
    expect(classificarFalhaAnthropic(new Anthropic.BadRequestError(400, {}, "ruim", new Headers())).tipo).toBe("permanente");
    expect(classificarFalhaAnthropic(new Anthropic.AuthenticationError(401, {}, "chave", new Headers())).tipo).toBe("permanente");
  });
});

describe("backoff", () => {
  it("cresce exponencialmente, com jitter, e respeita o teto", () => {
    const r = relogioFalso();
    expect(atrasoBackoff(0, r)).toBe(750);
    expect(atrasoBackoff(1, r)).toBe(1500);
    expect(atrasoBackoff(10, r)).toBe(22_500);
    expect(atrasoBackoff(2, { ...r, aleatorio: () => 0 })).toBe(2000);
    expect(atrasoBackoff(2, { ...r, aleatorio: () => 0.999 })).toBeLessThanOrEqual(4000);
  });
});

describe("limitador de taxa", () => {
  it("espera a janela de 1 minuto quando o RPM está cheio", async () => {
    const rel = relogioFalso();
    const l = new LimitadorTaxa(2, 100, rel);
    await l.aguardarVez(120_000);
    await l.aguardarVez(120_000);
    await l.aguardarVez(120_000);
    expect(rel.dormidas.length).toBe(1);
    expect(rel.dormidas[0]).toBeGreaterThanOrEqual(60_000);
  });
  it("desiste com limite_taxa se a espera passar do máximo", async () => {
    const l = new LimitadorTaxa(1, 100, relogioFalso());
    await l.aguardarVez(1000);
    await expect(l.aguardarVez(1000)).rejects.toMatchObject({ codigo: "limite_taxa" });
  });
  it("respeita o teto diário e zera à meia-noite do Pacífico", async () => {
    const rel = relogioFalso(Date.UTC(2026, 10, 25, 7, 59, 0));
    const l = new LimitadorTaxa(100, 2, rel);
    await l.aguardarVez(0);
    await l.aguardarVez(0);
    await expect(l.aguardarVez(0)).rejects.toMatchObject({ codigo: "cota_esgotada" });
    expect(diaDaCota(rel.agora())).toBe("2026-11-24");
    await rel.dormir(2 * 60_000);
    expect(diaDaCota(rel.agora())).toBe("2026-11-25");
    await expect(l.aguardarVez(0)).resolves.toBeUndefined();
  });
});

describe("circuit breaker", () => {
  it("abre depois de N falhas, deixa uma chamada de teste depois do tempo e fecha no sucesso", () => {
    const rel = relogioFalso();
    const c = new CircuitBreaker(2, 10_000, rel);
    c.falha();
    expect(c.estado).toBe("fechado");
    c.falha();
    expect(c.estado).toBe("aberto");
    expect(() => c.permitir()).toThrow(ErroLLM);
    void rel.dormir(10_001);
    expect(c.estado).toBe("meio_aberto");
    c.permitir();
    expect(() => c.permitir()).toThrow(/em teste/);
    c.sucesso();
    expect(c.estado).toBe("fechado");
  });
});

describe("cache em memória", () => {
  it("expira, respeita o tamanho máximo e devolve cópias", () => {
    let t = 0;
    const c = new CacheMemoria<{ a: number }>(2, 100, () => t);
    c.guardar("x", { a: 1 });
    c.guardar("y", { a: 2 });
    c.obter("x");
    c.guardar("z", { a: 3 });
    expect(c.obter("y")).toBeUndefined();
    const v = c.obter("x")!;
    v.a = 99;
    expect(c.obter("x")).toEqual({ a: 1 });
    t = 200;
    expect(c.obter("x")).toBeUndefined();
  });
  it("a chave é um hash, não o texto", () => {
    expect(CacheMemoria.chave("CPF [CPF] texto")).toMatch(/^[0-9a-f]{64}$/);
  });
});

/* ------------------------------ núcleo comum ------------------------------ */

describe("provedor sobre o núcleo (transporte simulado)", () => {
  it("429 por minuto: repete com o atraso pedido pela API e depois funciona; conta chamadas e tokens", async () => {
    const rel = relogioFalso();
    const { transporte, pedidos } = roteiro([new ErroApiFalso(429, corpo429Minuto), { saida: classificacaoOk }]);
    const p = provedor(transporte, {}, rel);
    await expect(p.classify(masc("texto"), CATS, OPS)).resolves.toEqual(classificacaoOk);
    expect(pedidos).toHaveLength(2);
    expect(rel.dormidas).toContain(7000);
    expect(p.usage()).toMatchObject({ chamadas: 2, novasTentativas: 1, tokensEntrada: 10, tokensSaida: 5 });
  });

  it("429 de cota diária: não repete, e as próximas chamadas nem saem do servidor", async () => {
    const { transporte, pedidos } = roteiro([new ErroApiFalso(429, corpo429Dia)]);
    const p = provedor(transporte);
    await expect(p.classify(masc("a"), CATS, OPS)).rejects.toMatchObject({ codigo: "cota_esgotada" });
    await expect(p.classify(masc("b"), CATS, OPS)).rejects.toMatchObject({ codigo: "cota_esgotada" });
    expect(pedidos).toHaveLength(1);
  });

  it("timeout: aborta a chamada, repete e no fim informa indisponível", async () => {
    const { transporte, pedidos } = roteiro(["pendurar", "pendurar"]);
    const p = provedor(transporte, { LLM_TIMEOUT_MS: "20", LLM_MAX_ATTEMPTS: "2" });
    await expect(p.classify(masc("a"), CATS, OPS)).rejects.toMatchObject({ codigo: "indisponivel" });
    expect(pedidos).toHaveLength(2);
    expect(pedidos.every((x) => x.signal.aborted)).toBe(true);
  });

  it("5xx seguidos abrem o circuito: a chamada seguinte falha na hora, sem rede", async () => {
    const { transporte, pedidos } = roteiro([new ErroApiFalso(503), new ErroApiFalso(503), new ErroApiFalso(500)]);
    const p = provedor(transporte, { LLM_CIRCUIT_FAILURES: "3" });
    await expect(p.classify(masc("a"), CATS, OPS)).rejects.toMatchObject({ codigo: "indisponivel" });
    await expect(p.classify(masc("b"), CATS, OPS)).rejects.toMatchObject({ codigo: "indisponivel" });
    expect(pedidos).toHaveLength(3);
  });

  it("400 não é repetido", async () => {
    const { transporte, pedidos } = roteiro([new ErroApiFalso(400)]);
    await expect(provedor(transporte).classify(masc("a"), CATS, OPS)).rejects.toMatchObject({ codigo: "api" });
    expect(pedidos).toHaveLength(1);
  });

  it("saída fora do schema, recusa e resposta cortada são rejeitadas", async () => {
    const { transporte } = roteiro([{ saida: { tipo: "multa", motivo: "x" } }, { parada: "recusa" }, { parada: "max_tokens" }]);
    const p = provedor(transporte);
    await expect(p.classify(masc("a"), CATS, OPS)).rejects.toMatchObject({ codigo: "saida_invalida" });
    await expect(p.classify(masc("b"), CATS, OPS)).rejects.toMatchObject({ codigo: "recusa" });
    await expect(p.classify(masc("c"), CATS, OPS)).rejects.toMatchObject({ codigo: "saida_invalida" });
  });

  it("cache: a mesma entrada mascarada não gasta outra chamada", async () => {
    const { transporte, pedidos } = roteiro([{ saida: classificacaoOk }]);
    const c = cfg();
    const compartilhado = novoCompartilhado(c, relogioFalso());
    const mk = () => criarProvedor({ cfg: c, transporte, compartilhado, relogio: relogioFalso(), usoGlobal: new ContadorUso() });
    await mk().classify(masc("mesmo texto"), CATS, OPS);
    const p2 = mk();
    await p2.classify(masc("mesmo texto"), CATS, OPS);
    expect(pedidos).toHaveLength(1);
    expect(p2.usage()).toMatchObject({ chamadas: 0, cache: 1 });
  });

  it("sem chave ou sem modelo: erro de configuração, sem rede", async () => {
    const { transporte, pedidos } = roteiro([]);
    const c = lerConfig({ LLM_MODEL_EXTRACT: "m" });
    const p = criarProvedor({ cfg: c, transporte, compartilhado: novoCompartilhado(c), usoGlobal: new ContadorUso() });
    await expect(p.classify(masc("a"), CATS, OPS)).rejects.toMatchObject({ codigo: "configuracao" });
    expect(pedidos).toHaveLength(0);
  });

  it("limita o tamanho do texto enviado e usa o modelo de cada etapa", async () => {
    const { transporte, pedidos } = roteiro([{ saida: classificacaoOk }, { saida: { a: 1 } }]);
    const p = provedor(transporte, { LLM_MAX_INPUT_CHARS: "50", LLM_MODEL_CLASSIFY: "modelo-classif", LLM_MODEL_EXPLAIN: "modelo-expl" });
    await p.classify(masc("x".repeat(500)), CATS, OPS);
    expect(pedidos[0].texto).toContain("[TEXTO CORTADO]");
    expect(pedidos[0].texto.length).toBeLessThan(200);
    expect(pedidos[0].modelo).toBe("modelo-classif");
    await p.explain({ caso: {}, trechos: [], schema: z.object({ a: z.number() }) }, { sistema: "s", operacao: "explicar" });
    expect(pedidos[1].modelo).toBe("modelo-expl");
  });

  it("limites por modelo: cota esgotada no modelo de extração não bloqueia o de explicação", async () => {
    const { transporte, pedidos } = roteiro([new ErroApiFalso(429, corpo429Dia), { saida: { a: 1 } }]);
    const p = provedor(transporte, { LLM_MODEL_EXTRACT: "modelo-caro", LLM_MODEL_EXPLAIN: "modelo-lite", LLM_DAILY_BUDGET: "20", LLM_DAILY_BUDGET_EXPLAIN: "600" });
    await expect(p.extract(masc("a"), z.object({ a: z.number() }), { sistema: "s", operacao: "extrair" })).rejects.toMatchObject({ codigo: "cota_esgotada" });
    await expect(p.explain({ caso: {}, trechos: [], schema: z.object({ a: z.number() }) }, { sistema: "s", operacao: "explicar" })).resolves.toEqual({ a: 1 });
    expect(pedidos.map((x) => x.modelo)).toEqual(["modelo-caro", "modelo-lite"]);
  });

  it("provedor none nunca chama rede e informa erro de configuração", async () => {
    const p = provedorNenhum();
    await expect(p.classify(masc("a"), CATS, OPS)).rejects.toMatchObject({ codigo: "configuracao" });
    expect(p.usage()).toMatchObject({ provedor: "none", chamadas: 0 });
  });
});

/* ------------------------- orçamento de tempo (503) ------------------------ */

describe("orçamento de tempo por documento", () => {
  it("sob 503 contínuo, desiste antes de passar do prazo final (teto de latência)", async () => {
    const rel = relogioFalso();
    const { transporte, pedidos } = roteiro([new ErroApiFalso(503), new ErroApiFalso(503), new ErroApiFalso(503)]);
    const p = provedor(transporte, { LLM_MAX_ATTEMPTS: "3" }, rel);
    const inicio = rel.agora();
    // orçamento de 1 s: o backoff (≥ 750 ms) da 2ª tentativa já não cabe depois da 1ª falha + backoff
    await expect(p.classify(masc("a"), CATS, { ...OPS, prazoFinal: inicio + 1000 })).rejects.toMatchObject({ codigo: "tempo_esgotado" });
    expect(rel.agora() - inicio).toBeLessThanOrEqual(1000);
    expect(pedidos.length).toBeLessThan(3);
  });
  it("prazo já vencido: não chama o provedor", async () => {
    const rel = relogioFalso();
    const { transporte, pedidos } = roteiro([]);
    const p = provedor(transporte, {}, rel);
    await expect(p.classify(masc("a"), CATS, { ...OPS, prazoFinal: rel.agora() - 1 })).rejects.toMatchObject({ codigo: "tempo_esgotado" });
    expect(pedidos).toHaveLength(0);
  });
  it("a espera por vaga no limitador não passa do orçamento", async () => {
    const rel = relogioFalso();
    const { transporte, pedidos } = roteiro([{ saida: classificacaoOk }]);
    const p = provedor(transporte, { LLM_RATE_LIMIT_RPM: "1", LLM_MAX_WAIT_MS: "120000" }, rel);
    await p.classify(masc("a"), CATS, OPS);
    await expect(p.classify(masc("b"), CATS, { ...OPS, prazoFinal: rel.agora() + 5000 })).rejects.toMatchObject({ codigo: "tempo_esgotado" });
    expect(pedidos).toHaveLength(1);
  });
});

/* ------------------------------- transportes ------------------------------- */

const geminiFalso = vi.hoisted(() => ({ respostas: [] as unknown[], pedidos: [] as unknown[] }));
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = {
      generateContent: async (req: unknown) => {
        geminiFalso.pedidos.push(req);
        return geminiFalso.respostas.shift();
      },
    };
  },
}));

describe("transporte Gemini (SDK simulado)", () => {
  it("manda JSON Schema, instruções e texto; lê tokens (inclusive de raciocínio) e interpreta o JSON", async () => {
    const { transporteGemini } = await import("@/lib/providers/gemini");
    geminiFalso.respostas.push({
      text: JSON.stringify(classificacaoOk),
      candidates: [{ finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, thoughtsTokenCount: 15 },
    });
    const t = transporteGemini("k");
    const r = await t.chamar({ operacao: "classificar", modelo: "m", sistema: "S", texto: "T", schema: z.object({ tipo: z.string() }), maxTokens: 100, signal: new AbortController().signal });
    expect(r).toMatchObject({ saida: classificacaoOk, parada: "ok", tokensEntrada: 120, tokensSaida: 45 });
    const req = geminiFalso.pedidos.at(-1) as { model: string; contents: string; config: Record<string, unknown> };
    expect(req.model).toBe("m");
    expect(req.contents).toBe("T");
    expect(req.config.systemInstruction).toBe("S");
    expect(req.config.responseMimeType).toBe("application/json");
    expect(req.config.responseJsonSchema).toMatchObject({ type: "object" });
  });
  it("MAX_TOKENS, bloqueio e JSON inválido viram parada/saída tratáveis", async () => {
    const { transporteGemini } = await import("@/lib/providers/gemini");
    const t = transporteGemini("k");
    const req = { operacao: "x", modelo: "m", sistema: "S", texto: "T", schema: z.object({}), maxTokens: 10, signal: new AbortController().signal };
    geminiFalso.respostas.push({ text: "{", candidates: [{ finishReason: "MAX_TOKENS" }] });
    expect((await t.chamar(req)).parada).toBe("max_tokens");
    geminiFalso.respostas.push({ promptFeedback: { blockReason: "OTHER" } });
    expect((await t.chamar(req)).parada).toBe("recusa");
    geminiFalso.respostas.push({ text: "não é json", candidates: [{ finishReason: "STOP" }] });
    expect(await t.chamar(req)).toMatchObject({ parada: "ok", saida: undefined });
  });
});

describe("transporte Anthropic (cliente simulado)", () => {
  function clienteFalso(resposta: Record<string, unknown>) {
    const chamadas: { via: string; params: Record<string, unknown> }[] = [];
    const c = {
      messages: { parse: async (params: Record<string, unknown>) => (chamadas.push({ via: "messages", params }), resposta) },
      beta: { messages: { parse: async (params: Record<string, unknown>) => (chamadas.push({ via: "beta", params }), resposta) } },
    } as unknown as ClienteAnthropicMinimo;
    return { c, chamadas };
  }
  const req = { operacao: "extrair", modelo: "claude-x", sistema: "S", texto: "T", schema: z.object({ a: z.number() }), maxTokens: 100, signal: new AbortController().signal };

  it("usa saída estruturada, sem temperature, com effort e fallback de recusa (beta) por padrão; soma tokens", async () => {
    const { c, chamadas } = clienteFalso({ stop_reason: "end_turn", parsed_output: { a: 1 }, usage: { input_tokens: 50, output_tokens: 7, cache_read_input_tokens: 3 } });
    const r = await transporteAnthropic(cfg(), c).chamar(req);
    expect(r).toEqual({ saida: { a: 1 }, parada: "ok", tokensEntrada: 53, tokensSaida: 7 });
    const p = chamadas[0];
    expect(p.via).toBe("beta");
    expect(p.params).toMatchObject({ model: "claude-x", max_tokens: 100, system: "S", fallbacks: "default", messages: [{ role: "user", content: "T" }] });
    expect(p.params).not.toHaveProperty("temperature");
    expect((p.params.output_config as { effort: string }).effort).toBe("low");
  });
  it("com ANTHROPIC_REFUSAL_FALLBACK=off usa o endpoint normal; explicação usa o esforço próprio", async () => {
    const { c, chamadas } = clienteFalso({ stop_reason: "end_turn", parsed_output: { a: 1 }, usage: { input_tokens: 1, output_tokens: 1 } });
    await transporteAnthropic(cfg({ ANTHROPIC_REFUSAL_FALLBACK: "off" }), c).chamar({ ...req, operacao: "explicar" });
    expect(chamadas[0].via).toBe("messages");
    expect((chamadas[0].params.output_config as { effort: string }).effort).toBe("medium");
  });
  it("recusa e max_tokens viram parada tratável", async () => {
    expect((await transporteAnthropic(cfg(), clienteFalso({ stop_reason: "refusal", usage: {} }).c).chamar(req)).parada).toBe("recusa");
    expect((await transporteAnthropic(cfg(), clienteFalso({ stop_reason: "max_tokens", usage: {} }).c).chamar(req)).parada).toBe("max_tokens");
  });
  it("no núcleo: 529 (sobrecarga) é repetido e depois funciona", async () => {
    let n = 0;
    const c = {
      messages: { parse: async () => ({}) },
      beta: {
        messages: {
          parse: async () => {
            if (n++ === 0) throw new Anthropic.InternalServerError(529, {}, "overloaded", new Headers());
            return { stop_reason: "end_turn", parsed_output: { a: 2 }, usage: { input_tokens: 1, output_tokens: 1 } };
          },
        },
      },
    } as unknown as ClienteAnthropicMinimo;
    const c0 = cfg({ LLM_PROVIDER: "anthropic" });
    const rel = relogioFalso();
    const p = criarProvedor({ cfg: c0, transporte: transporteAnthropic(c0, c), compartilhado: novoCompartilhado(c0, rel), relogio: rel, usoGlobal: new ContadorUso() });
    await expect(p.extract(masc("a"), z.object({ a: z.number() }), { sistema: "s", operacao: "extrair" })).resolves.toMatchObject({ dados: { a: 2 } });
    expect(p.usage()).toMatchObject({ provedor: "anthropic", chamadas: 2, novasTentativas: 1 });
  });
});

/* -------------------------------- fallback -------------------------------- */

describe("fallback determinístico", () => {
  it("cota esgotada: responde com regex/templates e informa o motivo", async () => {
    const { transporte } = roteiro([new ErroApiFalso(429, corpo429Dia)]);
    const llm = comFallback(clienteMulta(provedor(transporte)), criarClienteHeuristico(), new ContadorUso());
    const r = await llm.classificar(masc("NOTIFICAÇÃO DE AUTUAÇÃO POR INFRAÇÃO DE TRÂNSITO órgão autuador DETRAN-XX texto texto texto"));
    expect(r.tipo).toBe("notificacao_autuacao");
    expect(llm.fallback?.()).toBe("cota_esgotada");
    expect(avisoDeFallback("cota_esgotada")).toMatch(/limite diário/);
    expect(avisoDeFallback("tempo_esgotado")).toMatch(/demorou demais/);
  });

  it("pipeline completo sem cota: não quebra, devolve campos e o aviso, e só texto mascarado saiu", async () => {
    const gab = JSON.parse(readFileSync(path.join("eval", "casos", "gabarito.json"), "utf8")) as {
      casos: { id: string; arquivo: string; pii: string[] }[];
    };
    const caso = gab.casos.find((c) => c.id === "na-17")!; // carta sem rótulos: as regras precisam do LLM
    const bytes = new Uint8Array(readFileSync(path.join("eval", "casos", caso.arquivo)));
    const { transporte, pedidos } = roteiro([new ErroApiFalso(429, corpo429Dia)]);
    const llm = comFallback(clienteMulta(provedor(transporte)), criarClienteHeuristico(), new ContadorUso());
    const { resposta } = await analisarDocumento(bytes, llm, "2026-11-13", { base: carregarBase(), combinado: true });
    expect(resposta.ok).toBe(true);
    if (!resposta.ok) return;
    expect(resposta.aviso_llm).toMatch(/limite diário/);
    expect(resposta.campos.codigo_infracao.valor).not.toBeNull();
    expect(pedidos).toHaveLength(1);
    for (const pii of caso.pii) expect(pedidos[0].texto).not.toContain(pii);
  });

  it("explicação sem cota usa os textos da base, com o template certo para penalidade", async () => {
    const { transporte } = roteiro([new ErroApiFalso(429, corpo429Dia)]);
    const llm = comFallback(clienteMulta(provedor(transporte)), criarClienteHeuristico(), new ContadorUso());
    const c: CamposConfirmados = {
      orgao_autuador: "DETRAN-XX",
      data_infracao: "2026-09-01",
      data_emissao: "2026-10-10",
      codigo_infracao: null,
      descricao: null,
      valor_centavos: null,
      local: null,
      prazo_defesa: "2026-12-10",
      tipo_documento: "penalidade",
    };
    const { resposta } = await explicarCaso(c, llm, "2026-11-13", carregarBase());
    if (!resposta.ok) throw new Error("falhou");
    expect(resposta.aviso_llm).toMatch(/limite diário/);
    const idsOpcoes = resposta.explicacao.opcoes.flatMap((a) => a.base_ids);
    expect(idsOpcoes).toContain("transito.recurso_penalidade.prazo_minimo");
    expect(idsOpcoes).not.toContain("transito.defesa_autuacao.prazo_minimo");
  });
});

describe("orçamento de tempo no pipeline (503 simulado, tempo real)", () => {
  it("análise sob 503 contínuo termina dentro do orçamento, com dados das regras e aviso", async () => {
    const gab = JSON.parse(readFileSync(path.join("eval", "casos", "gabarito.json"), "utf8")) as { casos: { id: string; arquivo: string }[] };
    const caso = gab.casos.find((c) => c.id === "na-17")!;
    const bytes = new Uint8Array(readFileSync(path.join("eval", "casos", caso.arquivo)));
    const sempre503: Transporte = {
      id: "gemini",
      classificarFalha,
      chamar: async () => {
        throw new ErroApiFalso(503);
      },
    };
    const c0 = cfg({ LLM_MAX_ATTEMPTS: "10" });
    const p = criarProvedor({ cfg: c0, transporte: sempre503, compartilhado: novoCompartilhado(c0), usoGlobal: new ContadorUso() });
    const inicio = Date.now();
    const orcamento = 2500;
    const llm = comFallback(clienteMulta(p, inicio + orcamento), criarClienteHeuristico(), new ContadorUso());
    const { resposta } = await analisarDocumento(bytes, llm, "2026-11-13", { base: carregarBase(), combinado: true, prazoFinal: inicio + orcamento });
    const gasto = Date.now() - inicio;
    expect(gasto).toBeLessThan(orcamento + 500);
    expect(resposta.ok).toBe(true);
    if (resposta.ok) expect(resposta.aviso_llm).toMatch(/demorou demais|não respondeu/);
  });
});

describe("regras primeiro (multa)", () => {
  it("documento que as regras resolvem sozinhas não chama o provedor", async () => {
    const bytes = new Uint8Array(readFileSync(path.join("eval", "casos", "na-06.pdf")));
    const { transporte, pedidos } = roteiro([]);
    const llm = comFallback(clienteMulta(provedor(transporte)), criarClienteHeuristico(), new ContadorUso());
    const { resposta, diag } = await analisarDocumento(bytes, llm, "2026-11-13", { base: carregarBase() });
    expect(resposta.ok).toBe(true);
    if (resposta.ok) expect(resposta.aviso_llm).toBeNull();
    expect(pedidos).toHaveLength(0);
    expect(Object.values(diag.origemCampos ?? {}).every((o) => o === "regras")).toBe(true);
  });
  it("carta sem rótulos: o LLM completa só os campos que as regras não resolveram", async () => {
    const bytes = new Uint8Array(readFileSync(path.join("eval", "casos", "na-17.pdf")));
    const vazio = { valor: null, confianca: 0, trecho_origem: null };
    const { transporte, pedidos } = roteiro([
      {
        saida: {
          orgao_autuador: vazio,
          data_infracao: vazio,
          data_emissao: vazio,
          codigo_infracao: vazio,
          descricao: vazio,
          valor: vazio,
          local: vazio,
          prazo_defesa: vazio,
          tipo_documento: { valor: "autuacao", confianca: 0.9, trecho_origem: null },
        },
      },
    ]);
    const llm = comFallback(clienteMulta(provedor(transporte)), criarClienteHeuristico(), new ContadorUso());
    const { diag } = await analisarDocumento(bytes, llm, "2026-11-13", { base: carregarBase() });
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].texto).toContain("<documento>");
    // campos que as regras já resolviam continuam vindo das regras
    expect(diag.origemCampos?.codigo_infracao).toBe("regras");
  });
});

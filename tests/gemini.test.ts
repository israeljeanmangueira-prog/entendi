import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { carregarBase } from "@/lib/knowledge/base";
import { CacheMemoria } from "@/lib/llm/cache";
import { avisoDeFallback, comFallback } from "@/lib/llm/comFallback";
import { lerConfigGemini, type ConfigGemini } from "@/lib/llm/config";
import { criarClienteGemini, type RequisicaoGemini, type RespostaGemini } from "@/lib/llm/gemini";
import { criarClienteHeuristico } from "@/lib/llm/heuristico";
import { CircuitBreaker, LimitadorTaxa, atrasoBackoff, classificarFalha, diaDaCota, type Relogio } from "@/lib/llm/resiliencia";
import { ErroLLM } from "@/lib/llm/tipos";
import { ContadorUso } from "@/lib/llm/uso";
import { analisarDocumento } from "@/lib/pipeline/analisar";
import { explicarCaso } from "@/lib/pipeline/explicar";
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

/** Erro no formato do ApiError do SDK (status + corpo JSON na mensagem). */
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

const classificacaoOk = JSON.stringify({ tipo: "notificacao_autuacao", motivo: "título" });

function cfg(extra: Partial<ConfigGemini> = {}): ConfigGemini {
  return {
    ...lerConfigGemini({}),
    GEMINI_API_KEY: "chave-falsa",
    GEMINI_MODEL_EXTRACT: "modelo-falso",
    GEMINI_RPM: 100,
    GEMINI_RPD: 1000,
    GEMINI_MAX_TENTATIVAS: 3,
    GEMINI_TIMEOUT_MS: 1000,
    ...extra,
  };
}

/** Transporte roteirizado: cada chamada consome o próximo item (erro ou resposta). */
function roteiro(passos: (RespostaGemini | Error | "pendurar")[]) {
  const pedidos: RequisicaoGemini[] = [];
  const transporte = async (r: RequisicaoGemini): Promise<RespostaGemini> => {
    pedidos.push(r);
    const p = passos.shift();
    if (p === undefined) throw new Error("roteiro acabou");
    if (p === "pendurar") {
      return new Promise((_, rej) => r.signal.addEventListener("abort", () => rej(new Error("abortado"))));
    }
    if (p instanceof Error) throw p;
    return p;
  };
  return { transporte, pedidos };
}

const ok = (texto: string): RespostaGemini => ({ texto, finishReason: "STOP" });

/* --------------------------------- config -------------------------------- */

describe("config do Gemini", () => {
  it("padrões: plano gratuito, sem modelo fixo, chamada combinada", () => {
    const c = lerConfigGemini({});
    expect(c.GEMINI_TIER).toBe("free");
    expect(c.GEMINI_MODEL_EXTRACT).toBeUndefined();
    expect(c.GEMINI_CLASSIFICAR_E_EXTRAIR_JUNTOS).toBe(true);
  });
  it("variáveis vazias contam como não definidas; números e booleanos vêm do ambiente", () => {
    const c = lerConfigGemini({ GEMINI_API_KEY: "  ", GEMINI_RPM: "12", GEMINI_CLASSIFICAR_E_EXTRAIR_JUNTOS: "false", GEMINI_TIER: "paid" });
    expect(c.GEMINI_API_KEY).toBeUndefined();
    expect(c.GEMINI_RPM).toBe(12);
    expect(c.GEMINI_CLASSIFICAR_E_EXTRAIR_JUNTOS).toBe(false);
    expect(c.GEMINI_TIER).toBe("paid");
  });
  it("rejeita GEMINI_TIER inválido", () => {
    expect(() => lerConfigGemini({ GEMINI_TIER: "gratis" })).toThrow();
  });
});

/* ------------------------------ resiliência ------------------------------ */

describe("classificação de erros da API", () => {
  it("429 por minuto é transitório e traz o retryDelay", () => {
    expect(classificarFalha(new ErroApiFalso(429, corpo429Minuto))).toEqual({ tipo: "transitoria", status: 429, retryAfterMs: 7000 });
  });
  it("429 de cota diária não é repetido", () => {
    expect(classificarFalha(new ErroApiFalso(429, corpo429Dia)).tipo).toBe("cota_diaria");
  });
  it("5xx, 408 e erro de rede são transitórios; 400/401/402/403 são permanentes", () => {
    for (const s of [500, 503, 504, 408]) expect(classificarFalha(new ErroApiFalso(s)).tipo).toBe("transitoria");
    expect(classificarFalha(new TypeError("fetch failed")).tipo).toBe("transitoria");
    for (const s of [400, 401, 402, 403]) expect(classificarFalha(new ErroApiFalso(s)).tipo).toBe("permanente");
  });
});

describe("backoff", () => {
  it("cresce exponencialmente, com jitter, e respeita o teto", () => {
    const r = relogioFalso();
    expect(atrasoBackoff(0, r)).toBe(750); // 1000 → metade fixa + 0,5 × metade
    expect(atrasoBackoff(1, r)).toBe(1500);
    expect(atrasoBackoff(10, r)).toBe(22_500); // teto 30 s
    const r0 = { ...r, aleatorio: () => 0 };
    const r1 = { ...r, aleatorio: () => 0.999 };
    expect(atrasoBackoff(2, r0)).toBe(2000);
    expect(atrasoBackoff(2, r1)).toBeLessThanOrEqual(4000);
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
    // 07:59 UTC = 23:59 em Los Angeles (horário padrão, UTC-8)
    const rel = relogioFalso(Date.UTC(2026, 10, 25, 7, 59, 0));
    const l = new LimitadorTaxa(100, 2, rel);
    await l.aguardarVez(0);
    await l.aguardarVez(0);
    await expect(l.aguardarVez(0)).rejects.toMatchObject({ codigo: "cota_esgotada" });
    expect(diaDaCota(rel.agora())).toBe("2026-11-24");
    await rel.dormir(2 * 60_000); // passa da meia-noite no Pacífico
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
    c.permitir(); // chamada de teste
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
    c.obter("x"); // x passa a ser o mais recente
    c.guardar("z", { a: 3 }); // descarta y
    expect(c.obter("y")).toBeUndefined();
    const v = c.obter("x")!;
    v.a = 99;
    expect(c.obter("x")).toEqual({ a: 1 });
    t = 200;
    expect(c.obter("x")).toBeUndefined();
  });
  it("a chave é um hash, não o texto", () => {
    const k = CacheMemoria.chave("CPF [CPF] texto");
    expect(k).toMatch(/^[0-9a-f]{64}$/);
  });
});

/* ----------------------------- cliente Gemini ----------------------------- */

describe("cliente Gemini (transporte simulado)", () => {
  it("429 por minuto: repete com o atraso pedido pela API e depois funciona", async () => {
    const rel = relogioFalso();
    const { transporte, pedidos } = roteiro([new ErroApiFalso(429, corpo429Minuto), ok(classificacaoOk)]);
    const uso = new ContadorUso();
    const g = criarClienteGemini({ cfg: cfg(), transporte, relogio: rel, uso });
    await expect(g.classificar("texto [CPF]")).resolves.toEqual({ tipo: "notificacao_autuacao", motivo: "título" });
    expect(pedidos).toHaveLength(2);
    expect(rel.dormidas).toContain(7000);
    expect(uso.total("nova_tentativa")).toBe(1);
  });

  it("429 de cota diária: não repete, e as próximas chamadas nem saem do servidor", async () => {
    const { transporte, pedidos } = roteiro([new ErroApiFalso(429, corpo429Dia)]);
    const g = criarClienteGemini({ cfg: cfg(), transporte, relogio: relogioFalso() });
    await expect(g.classificar("a")).rejects.toMatchObject({ codigo: "cota_esgotada" });
    await expect(g.classificar("b")).rejects.toMatchObject({ codigo: "cota_esgotada" });
    expect(pedidos).toHaveLength(1);
  });

  it("timeout: aborta a chamada, repete e no fim informa indisponível", async () => {
    const { transporte, pedidos } = roteiro(["pendurar", "pendurar"]);
    const g = criarClienteGemini({ cfg: cfg({ GEMINI_TIMEOUT_MS: 20, GEMINI_MAX_TENTATIVAS: 2 }), transporte, relogio: relogioFalso() });
    await expect(g.classificar("a")).rejects.toMatchObject({ codigo: "indisponivel" });
    expect(pedidos).toHaveLength(2);
    expect(pedidos.every((p) => p.signal.aborted)).toBe(true);
  });

  it("5xx seguidos abrem o circuito: a chamada seguinte falha na hora, sem rede", async () => {
    const { transporte, pedidos } = roteiro([new ErroApiFalso(503), new ErroApiFalso(503), new ErroApiFalso(500)]);
    const g = criarClienteGemini({
      cfg: cfg({ GEMINI_MAX_TENTATIVAS: 3, GEMINI_CIRCUITO_FALHAS: 3 }),
      transporte,
      relogio: relogioFalso(),
    });
    await expect(g.classificar("a")).rejects.toMatchObject({ codigo: "indisponivel" });
    await expect(g.classificar("b")).rejects.toMatchObject({ codigo: "indisponivel" });
    expect(pedidos).toHaveLength(3);
  });

  it("limites por modelo: cota esgotada no modelo de extração não bloqueia o de explicação", async () => {
    const { transporte, pedidos } = roteiro([
      new ErroApiFalso(429, corpo429Dia),
      ok(JSON.stringify({ o_que_e: [], opcoes: [], quando_buscar_ajuda: [] })),
    ]);
    const g = criarClienteGemini({
      cfg: cfg({ GEMINI_MODEL_EXTRACT: "modelo-caro", GEMINI_MODEL_EXPLAIN: "modelo-lite", GEMINI_RPD: 20, GEMINI_RPD_EXPLAIN: 600 }),
      transporte,
      relogio: relogioFalso(),
    });
    await expect(g.classificar("a")).rejects.toMatchObject({ codigo: "cota_esgotada" });
    await expect(g.explicar({ caso: {}, trechos: [] })).resolves.toBeDefined();
    expect(pedidos.map((p) => p.modelo)).toEqual(["modelo-caro", "modelo-lite"]);
  });

  it("400 não é repetido", async () => {
    const { transporte, pedidos } = roteiro([new ErroApiFalso(400)]);
    const g = criarClienteGemini({ cfg: cfg(), transporte, relogio: relogioFalso() });
    await expect(g.classificar("a")).rejects.toMatchObject({ codigo: "api" });
    expect(pedidos).toHaveLength(1);
  });

  it("saída fora do schema, JSON inválido e resposta cortada são rejeitados", async () => {
    const { transporte } = roteiro([
      ok(JSON.stringify({ tipo: "multa", motivo: "x" })),
      ok("{não é json"),
      { texto: '{"tipo":"outro"', finishReason: "MAX_TOKENS" },
    ]);
    const g = criarClienteGemini({ cfg: cfg(), transporte, relogio: relogioFalso() });
    await expect(g.classificar("a")).rejects.toMatchObject({ codigo: "saida_invalida" });
    await expect(g.classificar("b")).rejects.toMatchObject({ codigo: "saida_invalida" });
    await expect(g.classificar("c")).rejects.toMatchObject({ codigo: "saida_invalida" });
  });

  it("cache: a mesma entrada mascarada não gasta outra chamada", async () => {
    const { transporte, pedidos } = roteiro([ok(classificacaoOk)]);
    const uso = new ContadorUso();
    const g = criarClienteGemini({ cfg: cfg(), transporte, relogio: relogioFalso(), uso });
    await g.classificar("mesmo texto [CPF]");
    await g.classificar("mesmo texto [CPF]");
    expect(pedidos).toHaveLength(1);
    expect(uso.total("cache")).toBe(1);
  });

  it("sem chave ou sem modelo: erro de configuração, sem rede", async () => {
    const { transporte, pedidos } = roteiro([]);
    const g = criarClienteGemini({ cfg: cfg({ GEMINI_API_KEY: undefined }), transporte, relogio: relogioFalso() });
    await expect(g.classificar("a")).rejects.toMatchObject({ codigo: "configuracao" });
    expect(pedidos).toHaveLength(0);
  });

  it("limita o tamanho do texto enviado e manda o schema JSON e o modelo configurado", async () => {
    const { transporte, pedidos } = roteiro([ok(classificacaoOk)]);
    const g = criarClienteGemini({ cfg: cfg({ GEMINI_MAX_CHARS_ENTRADA: 50 }), transporte, relogio: relogioFalso() });
    await g.classificar("x".repeat(500));
    expect(pedidos[0].texto).toContain("[TEXTO CORTADO]");
    expect(pedidos[0].texto.length).toBeLessThan(200);
    expect(pedidos[0].modelo).toBe("modelo-falso");
    expect(pedidos[0].jsonSchema).toMatchObject({ type: "object", required: ["tipo", "motivo"] });
  });
});

/* ------------------------------- fallback -------------------------------- */

describe("fallback determinístico", () => {
  it("cota esgotada: responde com regex/templates e informa o motivo", async () => {
    const { transporte } = roteiro([new ErroApiFalso(429, corpo429Dia)]);
    const g = criarClienteGemini({ cfg: cfg(), transporte, relogio: relogioFalso() });
    const llm = comFallback(g, criarClienteHeuristico(), new ContadorUso());
    const r = await llm.classificar("NOTIFICAÇÃO DE AUTUAÇÃO POR INFRAÇÃO DE TRÂNSITO órgão autuador DETRAN-XX texto texto texto");
    expect(r.tipo).toBe("notificacao_autuacao");
    expect(llm.fallback?.()).toBe("cota_esgotada");
    expect(avisoDeFallback("cota_esgotada")).toMatch(/limite diário/);
  });

  it("pipeline completo sem cota: não quebra, devolve campos e o aviso, e só texto mascarado saiu", async () => {
    const gab = JSON.parse(readFileSync(path.join("eval", "casos", "gabarito.json"), "utf8")) as {
      casos: { id: string; arquivo: string; pii: string[] }[];
    };
    const caso = gab.casos.find((c) => c.id === "na-06")!; // PDF com texto: sem OCR, teste rápido
    const bytes = new Uint8Array(readFileSync(path.join("eval", "casos", caso.arquivo)));
    const { transporte, pedidos } = roteiro([new ErroApiFalso(429, corpo429Dia)]);
    const g = criarClienteGemini({ cfg: cfg(), transporte, relogio: relogioFalso() });
    const llm = comFallback(g, criarClienteHeuristico(), new ContadorUso());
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
    const g = criarClienteGemini({ cfg: cfg(), transporte, relogio: relogioFalso() });
    const llm = comFallback(g, criarClienteHeuristico(), new ContadorUso());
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
    expect(idsOpcoes).toContain("ctb-282-recurso-prazo-minimo");
    expect(idsOpcoes).not.toContain("ctb-281a-defesa-previa-prazo-minimo");
  });
});

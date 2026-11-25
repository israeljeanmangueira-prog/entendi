/**
 * Integração: rotas HTTP reais (route handlers), sem provedor de LLM configurado (cai nas regras).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { POST as analisar } from "@/app/api/analisar/route";
import { POST as explicar } from "@/app/api/explicar/route";
import { DECLARACAO_TESTE } from "@/lib/schemas";

function pedidoAnalisar(declarar: boolean, arquivo = "na-06.pdf", tipo = "application/pdf") {
  const fd = new FormData();
  fd.append("arquivo", new File([readFileSync(path.join("eval", "casos", arquivo))], arquivo, { type: tipo }));
  if (declarar) fd.append("declaracao", DECLARACAO_TESTE);
  return new Request("http://localhost/api/analisar", { method: "POST", body: fd });
}

describe("POST /api/analisar (modo de teste)", () => {
  it("recusa sem a declaração de documento fictício ou autorizado (a caixa da tela não basta)", async () => {
    const res = await analisar(pedidoAnalisar(false));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, motivo: "declaracao_obrigatoria" });
  });
  it("aceita com a declaração e responde sem cache", async () => {
    const res = await analisar(pedidoAnalisar(true));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const j = await res.json();
    expect(j.ok).toBe(true);
  });
});

describe("POST /api/explicar", () => {
  it("rejeita corpo inválido sem expor detalhes internos", async () => {
    const res = await explicar(new Request("http://localhost/api/explicar", { method: "POST", body: "{não é json" }));
    expect(res.status).toBe(400);
    const texto = await res.text();
    expect(texto).not.toMatch(/at |stack|Error:/);
  });
});

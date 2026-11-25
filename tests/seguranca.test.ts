import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { POST as analisar } from "@/app/api/analisar/route";
import { POST as explicar } from "@/app/api/explicar/route";
import { DECLARACAO_TESTE } from "@/lib/schemas";
import { LimitePorIp, ipDoCliente, lerCorpoLimitado, origemPermitida } from "@/lib/seguranca/http";

/** Corpo em fluxo, SEM Content-Length (como um envio chunked). */
function fluxo(bytesTotais: number, pedaco = 64 * 1024) {
  let enviados = 0;
  return new ReadableStream<Uint8Array>({
    pull(c) {
      if (enviados >= bytesTotais) return c.close();
      const n = Math.min(pedaco, bytesTotais - enviados);
      enviados += n;
      c.enqueue(new Uint8Array(n));
    },
  });
}

describe("rate limit por IP", () => {
  it("libera até o limite por minuto e depois informa a espera", () => {
    let t = 0;
    const l = new LimitePorIp(2, () => t);
    expect(l.verificar("a")).toBeNull();
    expect(l.verificar("a")).toBeNull();
    expect(l.verificar("a")).toBeGreaterThan(0);
    expect(l.verificar("b")).toBeNull(); // outro IP, outra janela
    t = 61_000;
    expect(l.verificar("a")).toBeNull();
  });
  it("lê o IP do x-forwarded-for (primeiro da lista)", () => {
    expect(ipDoCliente(new Request("http://x", { headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" } }))).toBe("203.0.113.9");
    expect(ipDoCliente(new Request("http://x"))).toBe("local");
  });
});

describe("origem", () => {
  it("aceita o próprio site e pedidos sem Origin; recusa outro site", () => {
    expect(origemPermitida(new Request("http://localhost/api", { headers: { origin: "http://localhost:3000", host: "localhost:3000" } }))).toBe(true);
    expect(origemPermitida(new Request("http://localhost/api"))).toBe(true);
    expect(origemPermitida(new Request("http://localhost/api", { headers: { origin: "https://site-malicioso.example", host: "localhost:3000" } }))).toBe(false);
  });
});

describe("corpo com teto real", () => {
  it("corta um envio chunked que passa do teto, sem ler tudo", async () => {
    const req = new Request("http://x", { method: "POST", body: fluxo(5 * 1024 * 1024), duplex: "half" } as RequestInit);
    expect(await lerCorpoLimitado(req, 1024 * 1024)).toBeNull();
  });
  it("lê o corpo dentro do teto", async () => {
    const req = new Request("http://x", { method: "POST", body: fluxo(1000), duplex: "half" } as RequestInit);
    expect((await lerCorpoLimitado(req, 1024 * 1024))?.byteLength).toBe(1000);
  });
});

describe("rotas protegidas", () => {
  it("/api/analisar recusa envio chunked gigante sem Content-Length (413)", async () => {
    const req = new Request("http://localhost/api/analisar", {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=x", "x-forwarded-for": "198.51.100.1" },
      body: fluxo(20 * 1024 * 1024),
      duplex: "half",
    } as RequestInit);
    expect((await analisar(req)).status).toBe(413);
  });
  it("/api/analisar e /api/explicar recusam POST de outro site (403)", async () => {
    const h = { origin: "https://site-malicioso.example", host: "localhost:3000" };
    expect((await analisar(new Request("http://localhost/api/analisar", { method: "POST", headers: h, body: "x" }))).status).toBe(403);
    expect((await explicar(new Request("http://localhost/api/explicar", { method: "POST", headers: h, body: "{}" }))).status).toBe(403);
  });
  it("/api/explicar limita pedidos por IP (429 com Retry-After)", async () => {
    const pedir = () =>
      explicar(new Request("http://localhost/api/explicar", { method: "POST", headers: { "x-forwarded-for": "192.0.2.77" }, body: "{" }));
    const status: number[] = [];
    for (let i = 0; i < 31; i++) status.push((await pedir()).status);
    expect(status.slice(0, 30).every((s) => s === 400)).toBe(true);
    const ultima = await pedir();
    expect(ultima.status).toBe(429);
    expect(Number(ultima.headers.get("retry-after"))).toBeGreaterThan(0);
  });
  it("/api/analisar continua aceitando envio normal do próprio site", async () => {
    const fd = new FormData();
    fd.append("arquivo", new File([readFileSync(path.join("eval", "casos", "na-06.pdf"))], "na-06.pdf", { type: "application/pdf" }));
    fd.append("declaracao", DECLARACAO_TESTE);
    const res = await analisar(new Request("http://localhost/api/analisar", { method: "POST", headers: { "x-forwarded-for": "192.0.2.10" }, body: fd }));
    expect(res.status).toBe(200);
  });
});

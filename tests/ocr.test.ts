import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { carregarBase } from "@/lib/knowledge/base";
import { criarClienteHeuristico } from "@/lib/llm/heuristico";
import { analisarDocumento } from "@/lib/pipeline/analisar";
import { binarizarAdaptativo, estimarInclinacao } from "@/lib/pipeline/ocr";

describe("binarização adaptativa", () => {
  it("separa texto do fundo mesmo com sombra forte de um lado (onde um limiar global falha)", () => {
    // proporções de uma folha real: janela de ~1/16 da largura, traços de letra finos
    const w = 640;
    const h = 120;
    const img = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const fundo = x < w / 2 ? 230 : 90; // metade direita na sombra
        const texto = y >= 50 && y < 62 && x % 20 < 3; // traços finos nas duas metades
        img[y * w + x] = texto ? fundo - 60 : fundo;
      }
    }
    const bin = binarizarAdaptativo(img, w, h);
    const px = (x: number, y: number) => bin[y * w + x];
    // traços: pretos nas duas metades
    expect(px(101, 55)).toBe(0);
    expect(px(w / 2 + 101, 55)).toBe(0);
    // fundo: branco nas duas metades (um limiar global de 150 deixaria a metade direita toda preta)
    expect(px(110, 20)).toBe(255);
    expect(px(w / 2 + 110, 20)).toBe(255);
  });
});

describe("estimativa de inclinação", () => {
  async function linhasGiradas(graus: number) {
    const barras = Array.from({ length: 12 }, (_, i) => `<rect x="60" y="${60 + i * 50}" width="680" height="14" fill="black"/>`).join("");
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="700"><rect width="800" height="700" fill="white"/>${barras}</svg>`);
    return sharp(svg).rotate(graus, { background: "white" }).png().toBuffer();
  }
  it("acha o ângulo que endireita linhas inclinadas", async () => {
    expect(await estimarInclinacao(await linhasGiradas(3))).toBeCloseTo(-3, 0);
    expect(await estimarInclinacao(await linhasGiradas(-4))).toBeCloseTo(4, 0);
  });
  it("não gira o que já está reto", async () => {
    expect(await estimarInclinacao(await linhasGiradas(0))).toBe(0);
  });
});

describe("sondagem do OCR (casos sintéticos reais)", () => {
  const caso = (arq: string) => new Uint8Array(readFileSync(path.join("eval", "casos", arq)));
  const base = carregarBase();

  it("documento ilegível é recusado em segundos, com dicas de foto", async () => {
    const t0 = Date.now();
    const { resposta, diag } = await analisarDocumento(caso("na-30.jpg"), criarClienteHeuristico(), "2026-11-13", { base });
    expect(Date.now() - t0).toBeLessThan(10_000);
    expect(resposta).toMatchObject({ ok: false, motivo: "ilegivel" });
    if (!resposta.ok) expect(resposta.mensagem).toMatch(/luz|sombra/);
    expect(diag.erroOCR).toBe("ilegivel");
  });

  it("foto escura mas legível NÃO é recusada pela sondagem", async () => {
    const { resposta } = await analisarDocumento(caso("na-13.jpg"), criarClienteHeuristico(), "2026-11-13", { base });
    expect(resposta.ok).toBe(true);
  });

  it("o OCR respeita o orçamento de tempo do documento", async () => {
    const t0 = Date.now();
    const { resposta } = await analisarDocumento(caso("na-03.png"), criarClienteHeuristico(), "2026-11-13", { base, prazoFinal: t0 + 2000 });
    expect(Date.now() - t0).toBeLessThan(6000);
    expect(resposta.ok === false || resposta.ok === true).toBe(true);
  });
});

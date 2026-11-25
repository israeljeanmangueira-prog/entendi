/**
 * Redação: tokens estáveis, mapa só em memória, segunda varredura e fail-closed (seção 7 do pedido).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { carregarBase } from "@/lib/knowledge/base";
import type { ClienteLLM } from "@/lib/llm/tipos";
import { criarClienteHeuristico } from "@/lib/llm/heuristico";
import { analisarDocumento } from "@/lib/pipeline/analisar";
import { MAX_CHARS_VERIFICAVEIS, desmascarar, redigir, varreduraResidual } from "@/lib/pipeline/redact";

describe("tokens estáveis e mapa", () => {
  it("o mesmo dado vira o mesmo token; dados diferentes, tokens diferentes", () => {
    const r = redigir("documentos 529.982.247-25 e de novo 529.982.247-25; outro 111.444.777-35");
    expect(r.seguro).toBe(true);
    expect(r.texto).toBe("documentos [CPF_1] e de novo [CPF_1]; outro [CPF_2]");
    expect(r.mapa.get("[CPF_1]")).toBe("529.982.247-25");
  });
  it("desmascarar devolve os valores reais (só para mostrar ao próprio usuário)", () => {
    const r = redigir("Nome: Joana Prado Vieira\nPlaca ABC1D23");
    expect(r.texto).not.toMatch(/Joana|ABC1D23/);
    expect(desmascarar(r.texto, r.mapa)).toMatch(/Joana Prado Vieira/);
    expect(desmascarar(r.texto, r.mapa)).toMatch(/ABC1D23/);
  });
});

describe("segunda varredura", () => {
  it("acha padrões estruturados que sobraram", () => {
    expect(varreduraResidual("contato a@b.com")).toContain("EMAIL");
    expect(varreduraResidual("doc 529.982.247-25")).toContain("CPF");
    expect(varreduraResidual("doc 1O1.2O2.3O3-O4 x 52998224725")).toContain("CPF");
    expect(varreduraResidual("tel (11) 98765-4321")).toContain("TELEFONE");
    expect(varreduraResidual("placa abc1d23")).toContain("PLACA");
  });
  it("não acusa datas, valores, códigos de infração, km e tokens", () => {
    expect(varreduraResidual("Data 15/03/2026, R$ 195,23, código 745-50, km 23,4, [CPF_1] [NOME_2]")).toEqual([]);
  });
});

describe("fail-closed", () => {
  it("texto grande demais não é verificado nem liberado", () => {
    const r = redigir("a ".repeat(MAX_CHARS_VERIFICAVEIS));
    expect(r.seguro).toBe(false);
    if (!r.seguro) expect(r.motivo).toBe("grande_demais");
  });
  it("erro interno em um detector vira inseguro (nada sai)", () => {
    // força uma exceção dentro da redação: texto que não é string
    const r = redigir(null as unknown as string);
    expect(r.seguro).toBe(false);
    if (!r.seguro) expect(r.motivo).toBe("erro");
  });

  it("pipeline com redação insegura NÃO chama o provedor, usa as regras locais e avisa", async () => {
    const chamado: string[] = [];
    const espiao: ClienteLLM = {
      ...criarClienteHeuristico(),
      classificar: async () => {
        chamado.push("classificar");
        throw new Error("não deveria");
      },
      extrair: async () => {
        chamado.push("extrair");
        throw new Error("não deveria");
      },
      classificarEExtrair: async () => {
        chamado.push("classificarEExtrair");
        throw new Error("não deveria");
      },
    };
    const bytes = new Uint8Array(readFileSync(path.join("eval", "casos", "na-06.pdf")));
    // redator que simula a segunda varredura achando um dado pessoal que sobrou
    const inseguro = (t: string) => {
      const r = redigir(t);
      return { ...r, seguro: false as const, motivo: "residuo" as const, residuos: ["CPF" as const], texto: String(r.texto) };
    };
    const { resposta, diag } = await analisarDocumento(bytes, espiao, "2026-11-13", { base: carregarBase(), combinado: true, redator: inseguro });
    expect(chamado).toEqual([]);
    expect(resposta.ok).toBe(true);
    if (resposta.ok) expect(resposta.aviso_llm).toMatch(/proteger seus dados/);
    expect(diag.fallback).toBe("privacidade");
  });
});

describe("número longo colado em letras pelo OCR", () => {
  it("é mascarado (antes escapava da 1ª etapa e só a varredura pegava, bloqueando o documento inteiro)", () => {
    const r = redigir("Auto de Infração nº380315811 e RENAVAMx7564442600y");
    expect(r.seguro).toBe(true);
    expect(String(r.texto)).not.toMatch(/380315811|7564442600/);
  });
});

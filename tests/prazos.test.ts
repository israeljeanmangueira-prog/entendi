import { describe, expect, it } from "vitest";
import { brParaIso, diferencaDias, hojeBrasil, somarDias } from "@/lib/calendar/datas";
import { contarDiasUteis, domingoDePascoa, proximoDiaUtil, sextaFeiraDaPaixao, classificarDia } from "@/lib/calendar/feriados";
import { carregarBase, carregarBaseDeTextos, regrasFeriadosDaBase } from "@/lib/knowledge/base";
import { calcularPrazos } from "@/lib/pipeline/deadlines";
import type { CamposConfirmados } from "@/lib/schemas";
import { readFileSync } from "node:fs";

const base = carregarBase();
const { regras } = regrasFeriadosDaBase(base);

const caso = (p: Partial<CamposConfirmados>): CamposConfirmados => ({
  orgao_autuador: "DETRAN-XX",
  data_infracao: "2026-10-01",
  data_emissao: "2026-10-10",
  codigo_infracao: "745-50",
  descricao: "Transitar em velocidade superior à máxima permitida",
  valor_centavos: 19523,
  local: "Av. Exemplo, 100",
  prazo_defesa: "2026-11-27",
  tipo_documento: "autuacao",
  ...p,
});

describe("datas", () => {
  it("converte formatos brasileiros", () => {
    expect(brParaIso("15/03/2026")).toBe("2026-03-15");
    expect(brParaIso("5.3.26")).toBe("2026-03-05");
    expect(brParaIso("31/02/2026")).toBeNull();
    expect(brParaIso("sem data")).toBeNull();
  });
  it("soma e subtrai sem erro de fuso, inclusive em ano bissexto", () => {
    expect(somarDias("2028-02-28", 1)).toBe("2028-02-29");
    expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(diferencaDias("2026-11-13", "2026-12-13")).toBe(30);
  });
  it("hoje no fuso de Brasília", () => {
    // 02:00 UTC de 14/11 ainda é 13/11 em Brasília (UTC-3)
    expect(hojeBrasil(new Date("2026-11-14T02:00:00Z"))).toBe("2026-11-13");
  });
});

describe("feriados", () => {
  it("calcula a Páscoa", () => {
    expect(domingoDePascoa(2024)).toBe("2024-03-31");
    expect(domingoDePascoa(2025)).toBe("2025-04-20");
    expect(domingoDePascoa(2026)).toBe("2026-04-05");
    expect(domingoDePascoa(2027)).toBe("2027-03-28");
    expect(sextaFeiraDaPaixao(2026)).toBe("2026-04-03");
  });
  it("monta a lista de feriados só com entradas verificadas da base", () => {
    expect(regras.fixos).toEqual(["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"]);
    expect(regras.incluirSextaDaPaixaoComoProvavel).toBe(true);
  });
  it("ignora feriado cuja entrada está a_verificar", () => {
    const txt = readFileSync("knowledge/geral/geral.yaml", "utf8").replace(
      /(id: geral\.feriados\.vinte_de_novembro[\s\S]*?status: )verificado_fonte/,
      "$1a_verificar",
    );
    const b = carregarBaseDeTextos([{ nome: "geral/geral.yaml", conteudo: txt, dominio: "geral" }]);
    expect(regrasFeriadosDaBase(b).regras.fixos).not.toContain("11-20");
  });
  it("classifica dias", () => {
    expect(classificarDia("2026-11-20", regras)).toBe("feriado_nacional");
    expect(classificarDia("2026-11-21", regras)).toBe("fim_de_semana");
    expect(classificarDia("2026-04-03", regras)).toBe("provavel_feriado");
    expect(classificarDia("2026-11-16", regras)).toBe("util");
  });
  it("conta dias úteis pulando fim de semana e feriados (15/11 num domingo, 20/11)", () => {
    // sex 13/11 -> seg 23/11: úteis = 16,17,18,19,23 (20 é feriado)
    expect(contarDiasUteis("2026-11-13", "2026-11-23", regras)).toBe(5);
  });
  it("conta dias úteis na virada do ano", () => {
    // 24/12/2026 (qui) -> 04/01/2027 (seg): 28,29,30,31/12 e 04/01
    expect(contarDiasUteis("2026-12-24", "2027-01-04", regras)).toBe(5);
  });
  it("conta negativo quando a data já passou", () => {
    expect(contarDiasUteis("2026-11-13", "2026-11-09", regras)).toBe(-4);
  });
  it("próximo dia útil", () => {
    expect(proximoDiaUtil("2026-12-25", regras)).toBe("2026-12-28");
  });
});

describe("calcularPrazos", () => {
  const hoje = "2026-11-13";
  it("usa a data do documento e mostra a fórmula", () => {
    const { prazos } = calcularPrazos(caso({}), hoje, base);
    expect(prazos[0].data_limite).toBe("2026-11-27");
    expect(prazos[0].dias_corridos_restantes).toBe(14);
    // 16,17,18,19,23,24,25,26,27 = 9 úteis
    expect(prazos[0].dias_uteis_restantes).toBe(9);
    expect(prazos[0].formula).toContain("27/11/2026");
    expect(prazos[0].origem).toBe("documento");
  });
  it("avisa quando o prazo cai no fim de semana, sem prorrogar por conta própria", () => {
    const { prazos } = calcularPrazos(caso({ prazo_defesa: "2026-11-28" }), hoje, base);
    expect(prazos[0].data_limite).toBe("2026-11-28");
    expect(prazos[0].avisos.join(" ")).toMatch(/sábado/);
    expect(prazos[0].avisos.join(" ")).toMatch(/não tenho informação verificada/i);
  });
  it("avisa quando o prazo cai em feriado nacional", () => {
    const { prazos } = calcularPrazos(caso({ prazo_defesa: "2026-12-25" }), hoje, base);
    expect(prazos[0].avisos.join(" ")).toMatch(/feriado nacional/);
  });
  it("avisa quando o prazo já passou", () => {
    const { prazos } = calcularPrazos(caso({ prazo_defesa: "2026-11-01" }), hoje, base);
    expect(prazos[0].dias_corridos_restantes).toBe(-12);
    expect(prazos[0].avisos[0]).toMatch(/já passou/);
  });
  it("sem data no documento, não calcula nada", () => {
    const { prazos } = calcularPrazos(caso({ prazo_defesa: null }), hoje, base);
    expect(prazos[0].data_limite).toBeNull();
    expect(prazos[0].dias_corridos_restantes).toBeNull();
  });
  it("calcula 80% só para notificação de penalidade", () => {
    expect(calcularPrazos(caso({}), hoje, base).valores).toHaveLength(0);
    const { valores } = calcularPrazos(caso({ tipo_documento: "penalidade" }), hoje, base);
    expect(valores[0].valor_centavos).toBe(15618); // 195,23 x 0,8 = 156,184
    expect(valores[0].base_ids).toEqual(["transito.pagamento.valor_80_por_cento"]);
  });
});

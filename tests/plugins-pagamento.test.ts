import { describe, expect, it } from "vitest";
import { carregarBase, utilizavel } from "@/lib/knowledge/base";
import { codigoArrecadacaoParaLinha, codigoBoletoParaLinha, dvGeralBoleto, fatorDaData, modulo10, modulo11Arrecadacao } from "@/lib/documentos/febraban";
import { criarClienteHeuristico } from "@/lib/llm/heuristico";
import { analisarBoleto } from "@/lib/plugins/boleto_bancario";
import { analisarGuia, tipoDaGuia } from "@/lib/plugins/guia_arrecadacao";
import { classificarPorSinais, PLUGINS } from "@/lib/plugins/registro";
import { analisarLinhaDigitavel } from "@/lib/pipeline/analisar";
import { codigosNoTexto } from "@/lib/pipeline/barcode";
import { explicarDocumento } from "@/lib/pipeline/explicarDocumento";
import type { ResultadoDocumento } from "@/lib/schemas";

const base = carregarBase();
const HOJE = "2026-11-26";

/** boleto sintético: banco 001, vencimento e valor dados, campo livre fixo */
function boleto(venc: string, centavos: number, banco = "001") {
  const sem = banco + "9" + String(fatorDaData(venc)) + String(centavos).padStart(10, "0") + "1234567890123456789012345";
  const cod = sem.slice(0, 4) + dvGeralBoleto(sem) + sem.slice(4);
  return codigoBoletoParaLinha(cod);
}
function guia(seg: string, centavos: number, id = "6") {
  const sem = "8" + seg + id + String(centavos).padStart(11, "0") + "0001" + "20261210" + "0".repeat(17);
  const dv = id === "6" || id === "7" ? modulo10(sem) : modulo11Arrecadacao(sem);
  return codigoArrecadacaoParaLinha(sem.slice(0, 3) + dv + sem.slice(3));
}
const trocar = (s: string, i: number) => s.slice(0, i) + String((Number(s[i]) + 1) % 10) + s.slice(i + 1);
const codigos = (a: { achados: { code: string }[] }) => a.achados.map((x) => x.code);

describe("boleto: achados", () => {
  const linha = boleto("2026-12-10", 15050);
  it("boleto íntegro e no prazo: nenhum alerta", () => {
    const a = analisarBoleto({ linha_digitavel: linha, valor_impresso: "15050", vencimento_impresso: "2026-12-10", banco_impresso: "001" }, HOJE);
    expect(a.boleto).toMatchObject({ banco: "001", valorCentavos: 15050, vencimento: "2026-12-10" });
    expect(a.achados).toEqual([]);
  });
  it("DV de campo adulterado → alerta", () => {
    expect(codigos(analisarBoleto({ linha_digitavel: trocar(linha, 3) }, HOJE))).toContain("dv_invalido");
  });
  it("tamanho errado → alerta", () => {
    expect(codigos(analisarBoleto({ linha_digitavel: linha.slice(0, 46) }, HOJE))).toContain("tamanho_incorreto");
  });
  it("valor, vencimento e banco do código diferentes do impresso → alertas", () => {
    const a = analisarBoleto({ linha_digitavel: linha, valor_impresso: "15000", vencimento_impresso: "2026-12-11", banco_impresso: "341" }, HOJE);
    expect(codigos(a)).toEqual(expect.arrayContaining(["valor_divergente", "vencimento_divergente", "banco_divergente"]));
  });
  it("linha impressa diferente da lida no código de barras → alerta", () => {
    const outra = boleto("2026-12-10", 99999);
    expect(codigos(analisarBoleto({ linha_digitavel: linha, linha_impressa: outra }, HOJE))).toContain("linha_diferente_do_codigo");
  });
  it("vencido é fato (sem calcular encargos)", () => {
    const a = analisarBoleto({ linha_digitavel: boleto("2026-11-01", 100) }, HOJE);
    expect(codigos(a)).toContain("vencido");
    expect(JSON.stringify(a.achados)).not.toMatch(/juros|multa de mora/i);
  });
  it("fator que se repete: a data impressa escolhe o ciclo (sem falso alerta)", () => {
    const antigo = boleto("2003-05-04", 27371);
    const a = analisarBoleto({ linha_digitavel: antigo, vencimento_impresso: "2003-05-04" }, HOJE);
    expect(a.boleto?.vencimento).toBe("2003-05-04");
    expect(codigos(a)).not.toContain("vencimento_divergente");
  });
  it("linha de arrecadação no plugin de boleto → tipo errado", () => {
    expect(codigos(analisarBoleto({ linha_digitavel: guia("5", 100) }, HOJE))).toContain("tipo_errado");
  });
  it("valores confirmados em formato inválido são ignorados (vêm do navegador)", () => {
    expect(() => analisarBoleto({ linha_digitavel: linha, valor_impresso: "abc", vencimento_impresso: "31/02/2026" }, HOJE)).not.toThrow();
  });
});

describe("guia: achados e tipo", () => {
  it("tipo por sinais", () => {
    expect(tipoDaGuia("DOCUMENTO DE ARRECADAÇÃO DE RECEITAS FEDERAIS - DARF")?.id).toBe("darf");
    expect(tipoDaGuia("IPTU 2026 - Prefeitura")?.id).toBe("iptu");
    expect(tipoDaGuia("Conta de energia elétrica")).toBeNull();
  });
  it("guia íntegra: sem alertas", () => {
    const a = analisarGuia({ linha_digitavel: guia("5", 12345), valor_impresso: "12345", tipo_guia: "DARF" }, HOJE);
    expect(a.arrecadacao).toMatchObject({ segmento: "5", valorCentavos: 12345 });
    expect(a.achados.filter((x) => x.severity === "alerta")).toEqual([]);
  });
  it("DV adulterado (módulo 10 e módulo 11) → alerta", () => {
    expect(codigos(analisarGuia({ linha_digitavel: trocar(guia("5", 12345), 5) }, HOJE))).toContain("dv_invalido");
    expect(codigos(analisarGuia({ linha_digitavel: trocar(guia("5", 12345, "8"), 14) }, HOJE))).toContain("dv_invalido");
  });
  it("valor divergente, tipo incompatível com o segmento e vencida", () => {
    const a = analisarGuia({ linha_digitavel: guia("3", 12345), valor_impresso: "12000", tipo_guia: "DARF", vencimento_impresso: "2026-11-01" }, HOJE);
    expect(codigos(a)).toEqual(expect.arrayContaining(["valor_divergente", "tipo_incompativel", "vencida"]));
  });
  it("valor de referência (identificador 7) não vira reais", () => {
    expect(codigos(analisarGuia({ linha_digitavel: guia("1", 500, "7") }, HOJE))).toContain("valor_referencia");
  });
});

describe("leitura no texto e classificação", () => {
  it("acha a linha digitável impressa no texto do OCR (com pontos, espaços e O no lugar de 0)", () => {
    const l = boleto("2026-12-10", 15050);
    const impressa = `${l.slice(0, 5)}.${l.slice(5, 10)} ${l.slice(10, 15)}.${l.slice(15, 21)} ${l.slice(21, 26)}.${l.slice(26, 32)} ${l[32]} ${l.slice(33)}`.replace(/0/, "O");
    const r = codigosNoTexto(`Banco do Exemplo\n${impressa}\nPagável em qualquer banco`, HOJE);
    expect(r[0]).toMatchObject({ digitos: l, fonte: "texto" });
    expect(r[0].resultado.valido).toBe(true);
  });
  it("código de boleto puxa o plugin de boleto; de arrecadação, o de guia; multa continua na frente", () => {
    const cb = codigosNoTexto(boleto("2026-12-10", 1), HOJE);
    const cg = codigosNoTexto(guia("5", 1), HOJE);
    expect(classificarPorSinais("qualquer", PLUGINS, cb)[0].plugin.id).toBe("boleto_bancario");
    expect(classificarPorSinais("qualquer", PLUGINS, cg)[0].plugin.id).toBe("guia_arrecadacao");
    expect(classificarPorSinais("NOTIFICAÇÃO DE AUTUAÇÃO", PLUGINS, cb)[0].plugin.id).toBe("multa_transito");
  });
});

describe("pipeline com linha digitada e explicação", () => {
  it("linha de boleto → confirmação → explicação determinística, só com fontes utilizáveis", async () => {
    const { resposta } = await analisarLinhaDigitavel(boleto("2026-12-10", 15050), criarClienteHeuristico(), HOJE, { base });
    expect(resposta).toMatchObject({ ok: true, fluxo: "documento", plugin: "boleto_bancario", risco: "verde" });
    if (!resposta.ok || resposta.fluxo !== "documento") return;
    const conf = Object.fromEntries(Object.entries(resposta.campos).filter(([, c]) => c.editavel).map(([k, c]) => [k, c.valor]));
    const ex = explicarDocumento({ plugin: resposta.plugin, tipo: resposta.tipo, campos: conf }, HOJE, base) as ResultadoDocumento;
    expect(ex.afirmacoes.length).toBeGreaterThan(3);
    for (const a of ex.afirmacoes) {
      if (a.tipo === "base") expect(utilizavel(base.porId.get(a.ref)!)).toBe(true);
      if (a.tipo === "campo" || a.tipo === "calculo") expect(Object.keys(ex.campos)).toContain(a.ref);
      expect(a.texto).not.toMatch(/você deve|recorra|pague\b|ilegal|indevid/i);
    }
    expect(ex.fontes.every((f) => f.revisao_humana === "pendente")).toBe(true);
  });
  it("linha com tamanho impossível é recusada com explicação", async () => {
    const { resposta } = await analisarLinhaDigitavel("123 456", criarClienteHeuristico(), HOJE, { base });
    expect(resposta).toMatchObject({ ok: false, motivo: "linha_invalida" });
  });
  it("plugin desconhecido não explica", () => {
    expect(explicarDocumento({ plugin: "inexistente", tipo: "x", campos: {} }, HOJE, base)).toBeNull();
  });
});

describe("severidade antes e depois da confirmação", () => {
  it("antes de confirmar, divergência com o impresso (lido por OCR) é atenção; depois, alerta", () => {
    const l = boleto("2026-12-10", 15050);
    const v = { linha_digitavel: l, valor_impresso: "15000" };
    expect(analisarBoleto(v, HOJE, "confirmada", true).achados.find((a) => a.code === "valor_divergente")?.severity).toBe("atencao");
    expect(analisarBoleto(v, HOJE).achados.find((a) => a.code === "valor_divergente")?.severity).toBe("alerta");
  });
  it("linha só lida do texto com DV errado: atenção, pedindo para conferir com o papel", () => {
    const a = analisarBoleto({ linha_digitavel: trocar(boleto("2026-12-10", 1), 3) }, HOJE, "texto", true).achados[0];
    expect(a).toMatchObject({ code: "dv_invalido", severity: "atencao" });
    expect(a.message).toMatch(/Confira os números com o papel/);
  });
});

describe("leitura da linha no texto (casos achados no eval)", () => {
  it("código do banco impresso antes da linha ('001-9 …') não impede achar a linha", () => {
    const l = boleto("2026-12-10", 15050, "001");
    const impressa = `001-9 ${l.slice(0, 5)}.${l.slice(5, 10)} ${l.slice(10, 15)}.${l.slice(15, 21)} ${l.slice(21, 26)}.${l.slice(26, 32)} ${l[32]} ${l.slice(33)}`;
    const r = codigosNoTexto(impressa, HOJE);
    expect(r.find((c) => c.digitos === l)?.resultado.valido).toBe(true);
  });
  it("guia impressa em 4 blocos com um dígito perdido pelo OCR vira guia (tamanho), não boleto", () => {
    const l = guia("5", 12345);
    const blocos = [0, 12, 24, 36].map((i) => `${l.slice(i, i + 11)}-${l[i + 11]}`);
    blocos[1] = blocos[1].slice(1); // OCR comeu um dígito
    const r = codigosNoTexto(blocos.join(" "), HOJE);
    const c = r.find((x) => x.digitos.length === 47)!;
    expect(c.formato).toBe("arrecadacao");
    expect(classificarPorSinais("x", PLUGINS, [c])[0].plugin.id).toBe("guia_arrecadacao");
    expect(codigos(analisarGuia({ linha_digitavel: c.digitos }, HOJE, "texto", true))).toContain("tamanho_incorreto");
  });
});

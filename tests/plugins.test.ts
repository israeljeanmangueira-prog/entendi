import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { lerConfig } from "@/lib/config";
import { carregarBase, utilizavel } from "@/lib/knowledge/base";
import { criarClienteHeuristico } from "@/lib/llm/heuristico";
import { analisarDocumento } from "@/lib/pipeline/analisar";
import { pluginMulta } from "@/lib/plugins/multa_transito";
import { PLUGINS, classificarPorSinais, pluginsHabilitados } from "@/lib/plugins/registro";
import type { CamposConfirmados } from "@/lib/schemas";

const base = carregarBase();

describe("registro de plugins", () => {
  it("todo plugin declara o contrato da seção 9 (id, nível de risco, versão, sinais, fixtures)", () => {
    for (const p of PLUGINS) {
      expect(p.id).toMatch(/^[a-z_]+$/);
      expect(["verde", "amarelo", "vermelho", "cinza"]).toContain(p.risk);
      expect(p.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(p.classifySignals.length).toBeGreaterThan(0);
      expect(p.evalFixtures).toBeTruthy();
    }
    expect(new Set(PLUGINS.map((p) => p.id)).size).toBe(PLUGINS.length);
  });
  it("classifica por sinais determinísticos (texto normalizado, sem acento)", () => {
    const r = classificarPorSinais("NOTIFICAÇÃO DE AUTUAÇÃO POR INFRAÇÃO DE TRÂNSITO", PLUGINS);
    expect(r[0].plugin.id).toBe("multa_transito");
    expect(r[0].sinais).toContain("titulo_autuacao");
    expect(classificarPorSinais("CONTA DE ENERGIA ELÉTRICA", PLUGINS)).toEqual([]);
  });
  it("FEATURE_<PLUGIN>=false desliga o plugin", () => {
    expect(pluginsHabilitados(lerConfig({})).map((p) => p.id)).toContain("multa_transito");
    expect(pluginsHabilitados(lerConfig({ FEATURE_MULTA_TRANSITO: "false" })).map((p) => p.id)).not.toContain("multa_transito");
  });
});

describe("plugin multa_transito", () => {
  const conf: CamposConfirmados = {
    orgao_autuador: "DETRAN-XX",
    data_infracao: "2026-10-01",
    data_emissao: "2026-10-10",
    codigo_infracao: "745-50",
    descricao: "x",
    valor_centavos: 19523,
    local: "y",
    prazo_defesa: "2026-11-27",
    tipo_documento: "autuacao",
  };
  it("é AMARELO e explica em três seções", () => {
    expect(pluginMulta.risk).toBe("amarelo");
    expect(pluginMulta.explainConstraints.secoes).toEqual(["o_que_e", "opcoes", "quando_buscar_ajuda"]);
  });
  it("o template determinístico só cita entradas utilizáveis da base", () => {
    const linhas = pluginMulta.renderTemplate(conf, base);
    expect(linhas.length).toBeGreaterThan(0);
    for (const l of linhas) for (const id of l.base_ids) expect(utilizavel(base.porId.get(id)!)).toBe(true);
  });
  it("prazos vêm do cálculo em código, com fórmula e fonte", () => {
    const prazos = pluginMulta.deadlines!(conf, base, "2026-11-13") as { data_limite: string; formula: string; base_ids: string[] }[];
    expect(prazos[0].data_limite).toBe("2026-11-27");
    expect(prazos[0].formula).toBeTruthy();
  });
  it("consulta à base por domínio, tipo e código", () => {
    expect(pluginMulta.knowledgeQuery(conf)).toEqual({ dominio: "transito", tipo_documento: "autuacao", codigo: "745-50" });
  });
});

describe("orquestrador com plugins", () => {
  const pdf = (id: string) => new Uint8Array(readFileSync(path.join("eval", "casos", id)));
  it("a resposta informa o plugin e o nível de risco", async () => {
    const { resposta, diag } = await analisarDocumento(pdf("na-06.pdf"), criarClienteHeuristico(), "2026-11-13", { base });
    expect(resposta).toMatchObject({ ok: true, plugin: "multa_transito", risco: "amarelo" });
    expect(diag.plugin).toBe("multa_transito");
  });
  it("documento sem sinais de nenhum plugin (e sem LLM) não é suportado", async () => {
    const { resposta } = await analisarDocumento(pdf("outro-03-guia-ipva.pdf"), criarClienteHeuristico(), "2026-11-13", { base });
    expect(resposta).toMatchObject({ ok: false, motivo: "nao_suportado" });
  });
});

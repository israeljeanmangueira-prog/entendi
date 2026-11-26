/**
 * Base de conhecimento: schema da seção 8, migração retrocompatível, aliases, bloqueios e checagens de CI.
 */
import { describe, expect, it } from "vitest";
import { carregarBase, carregarBaseDeTextos, entradaVerificada, recuperarParaExplicacao, utilizavel, verificarBase } from "@/lib/knowledge/base";

const entradaNova = (extra: Record<string, string> = {}) =>
  `
- id: transito.teste.exemplo
  dominio: transito
  topico: teste
  natureza: legal
  uso: [explicacao]
  titulo: Exemplo
  texto: Texto simples.
  condicoes: { tipo_documento: [autuacao], codigos_infracao: [] }
  fonte:
    titulo: CTB
    url: https://www.planalto.gov.br/ccivil_03/leis/l9503compilado.htm
    trecho_referencia: art. 1
    citacao: "texto literal"
  data_verificacao: ${extra.data_verificacao ?? "2026-11-13"}
  vigencia_inicio: null
  vigencia_fim: ${extra.vigencia_fim ?? "null"}
  status: ${extra.status ?? "verificado_fonte"}
  revisao_humana: ${extra.revisao_humana ?? "pendente"}
  revisado_por: ${extra.revisado_por ?? "null"}
  data_revisao: ${extra.data_revisao ?? "null"}
  notas: ""
`;

describe("base: arquivos do repositório", () => {
  const base = carregarBase();
  it("carrega knowledge/<dominio>/*.yaml com 39 entradas (9 de pagamentos), 30 verificadas na fonte e nenhuma aprovada por profissional", () => {
    expect(base.entradas).toHaveLength(39);
    expect(base.entradas.filter((e) => e.dominio === "pagamentos")).toHaveLength(9);
    expect(base.entradas.filter((e) => e.status === "verificado_fonte")).toHaveLength(30);
    expect(base.entradas.filter((e) => e.revisao_humana === "aprovada")).toHaveLength(0);
  });
  it("fonte técnica verificada exige URL https e citação", () => {
    for (const e of base.entradas.filter((x) => x.natureza === "tecnica" && x.status === "verificado_fonte")) {
      expect(e.fonte.url).toMatch(/^https:\/\//);
      expect(e.fonte.citacao).toBeTruthy();
    }
  });
  it("ids com namespace pelo domínio e ids antigos resolvem como alias", () => {
    for (const e of base.entradas) expect(e.id.startsWith(`${e.dominio}.`)).toBe(true);
    expect(base.porId.get("ctb-258-valores")?.id).toBe("transito.multa.valores_por_gravidade");
    expect(entradaVerificada(base, "orient-golpe")?.id).toBe("geral.orientacao.golpe");
  });
  it("passa na verificação de CI (sem URL ausente nem vigência vencida)", () => {
    expect(verificarBase(base, "2026-11-26", 180).filter((p) => p.gravidade === "erro")).toEqual([]);
  });
});

describe("base: migração retrocompatível do formato antigo", () => {
  const antigo = `
- id: ctb-999-exemplo
  natureza: legal
  uso: [explicacao]
  titulo: Exemplo antigo
  referencia: "CTB, art. 999"
  texto: Texto antigo.
  texto_fonte: "citação"
  fonte: https://www.planalto.gov.br/ccivil_03/leis/l9503compilado.htm
  data_verificacao: 2026-11-13
  status: verificado
  revisao_humana: aprovada
  aplica_a: { tipo_documento: [autuacao], codigos_infracao: [] }
`;
  it('"verificado" vira "verificado_fonte" com revisão PENDENTE (exige revisor e data no formato novo)', () => {
    const b = carregarBaseDeTextos([{ nome: "antigo.yaml", conteudo: antigo, dominio: "transito" }]);
    const e = b.porId.get("ctb-999-exemplo")!;
    expect(e.id).toBe("transito.legado.ctb_999_exemplo");
    expect(e.status).toBe("verificado_fonte");
    expect(e.revisao_humana).toBe("pendente");
    expect(e.fonte).toMatchObject({ url: "https://www.planalto.gov.br/ccivil_03/leis/l9503compilado.htm", trecho_referencia: "CTB, art. 999", citacao: "citação" });
  });
});

describe("base: o que pode ser usado", () => {
  const carregar = (extra: Record<string, string> = {}) => carregarBaseDeTextos([{ nome: "t.yaml", conteudo: entradaNova(extra), dominio: "transito" }]);
  it("a_verificar nunca alimenta explicação", () => {
    const b = carregar({ status: "a_verificar" });
    expect(recuperarParaExplicacao(b, "autuacao", null)).toEqual([]);
  });
  it("reprovada na revisão humana fica bloqueada mesmo verificada na fonte", () => {
    const b = carregar({ revisao_humana: "reprovada" });
    expect(utilizavel(b.entradas[0], "2026-11-26")).toBe(false);
    expect(recuperarParaExplicacao(b, "autuacao", null)).toEqual([]);
  });
  it("vigência vencida: não é usada e a CI acusa erro", () => {
    const b = carregar({ vigencia_fim: "2026-01-01" });
    expect(utilizavel(b.entradas[0], "2026-11-26")).toBe(false);
    expect(verificarBase(b, "2026-11-26", 180)).toContainEqual(expect.objectContaining({ gravidade: "erro", mensagem: expect.stringMatching(/vigência vencida/) }));
  });
  it("verificação antiga gera só aviso (KB_STALE_DAYS)", () => {
    const b = carregar({ data_verificacao: "2025-01-01" });
    const p = verificarBase(b, "2026-11-26", 180);
    expect(p).toContainEqual(expect.objectContaining({ gravidade: "aviso" }));
    expect(p.filter((x) => x.gravidade === "erro")).toEqual([]);
  });
  it("revisão aprovada exige revisor e data", () => {
    expect(() => carregar({ revisao_humana: "aprovada" })).toThrow(/revisado_por e data_revisao/);
    expect(() => carregar({ revisao_humana: "aprovada", revisado_por: "Fulana (advogada)", data_revisao: "2026-11-26" })).not.toThrow();
  });
  it("id duplicado falha no carregamento", () => {
    expect(() => carregarBaseDeTextos([{ nome: "t.yaml", conteudo: entradaNova() + entradaNova(), dominio: "transito" }])).toThrow(/duplicado/);
  });
  it("entrada legal verificada sem URL oficial falha", () => {
    const sem = entradaNova().replace("url: https://www.planalto.gov.br/ccivil_03/leis/l9503compilado.htm", "url: null");
    expect(() => carregarBaseDeTextos([{ nome: "t.yaml", conteudo: sem, dominio: "transito" }])).toThrow(/URL oficial/);
  });
});

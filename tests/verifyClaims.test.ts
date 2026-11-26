import { describe, expect, it } from "vitest";
import { carregarBase, carregarBaseDeTextos, recuperarParaExplicacao } from "@/lib/knowledge/base";
import { criarClienteHeuristico } from "@/lib/llm/heuristico";
import type { ClienteLLM } from "@/lib/llm";
import { explicarCaso } from "@/lib/pipeline/explicar";
import { numerosDe, verificarExplicacao } from "@/lib/pipeline/verifyClaims";
import type { CamposConfirmados, ExplicacaoLLM } from "@/lib/schemas";

const base = carregarBase();
const recuperadas = recuperarParaExplicacao(base, "autuacao", "745-50");
const caso = numerosDe("27/11/2026 14 9 R$ 195,23");

const um = (texto: string, base_ids: string[]): ExplicacaoLLM => ({
  o_que_e: [{ texto, base_ids }],
  opcoes: [],
  quando_buscar_ajuda: [],
});

const verificar = (texto: string, ids: string[]) => verificarExplicacao(um(texto, ids), recuperadas, caso).rejeicoes[0]?.motivo ?? null;

describe("verificador de afirmações", () => {
  it("aceita afirmação sustentada pelo trecho citado", () => {
    expect(verificar("O prazo da defesa prévia não pode ser menor que 30 dias.", ["transito.defesa_autuacao.prazo_minimo"])).toBeNull();
  });
  it("aceita números vindos dos dados do caso", () => {
    expect(verificar("A data limite no documento é 27/11/2026.", ["geral.orientacao.procurar_orgao"])).toBeNull();
  });
  it("rejeita afirmação sem id", () => {
    expect(verificar("Isto é uma notificação.", [])).toBe("sem_id");
  });
  it("rejeita id que não existe ou não foi recuperado para o caso", () => {
    expect(verificar("Texto qualquer.", ["inventado-123"])).toBe("id_invalido");
    // existe na base, mas é de penalidade -> não foi recuperado para autuação
    expect(verificar("Pode pagar com desconto.", ["transito.pagamento.valor_80_por_cento"])).toBe("id_invalido");
    // existe, mas está a_verificar
    expect(verificar("Pode pagar por 60%.", ["transito.pagamento.desconto_sne"])).toBe("id_invalido");
  });
  it("rejeita número que não está na fonte nem no caso", () => {
    expect(verificar("O prazo é de 15 dias.", ["transito.defesa_autuacao.prazo_minimo"])).toBe("numero_sem_fonte");
    expect(verificar("O prazo é de quinze dias.", ["transito.defesa_autuacao.prazo_minimo"])).toBe("numero_sem_fonte");
  });
  it("rejeita referência legal que não está no trecho citado", () => {
    expect(verificar("Conforme a Resolução do CONTRAN, há prazo.", ["transito.defesa_autuacao.prazo_minimo"])).toBe(
      "referencia_legal_sem_fonte",
    );
    expect(verificar("Isso está no art. 281-A do CTB.", ["transito.defesa_autuacao.prazo_minimo"])).toBeNull();
    expect(verificar("Isso está no art. 999 do CTB.", ["transito.defesa_autuacao.prazo_minimo"])).toBe("numero_sem_fonte");
  });
  it("rejeita frases que mandam pagar/recorrer ou recomendam uma opção", () => {
    for (const t of ["Você deve pagar a multa.", "Recorra o quanto antes.", "Recomendo apresentar defesa.", "O melhor é pagar logo."]) {
      expect(verificar(t, ["transito.defesa_autuacao.prazo_minimo"])).toBe("imperativo_proibido");
    }
  });
  it("a base rejeita entrada 'verificado' sem fonte oficial", () => {
    const yaml = `- id: x
  natureza: legal
  uso: [explicacao]
  titulo: t
  referencia: null
  texto: algo
  texto_fonte: "algo"
  fonte: https://blog-qualquer.com/multas
  data_verificacao: 2026-11-13
  status: verificado
  revisao_humana: pendente
  aplica_a: { tipo_documento: [autuacao] }`;
    expect(() => carregarBaseDeTextos([{ nome: "x.yaml", conteudo: yaml }])).toThrow(/URL oficial/);
  });
});

describe("explicarCaso (ponta a ponta com LLM falso)", () => {
  const c: CamposConfirmados = {
    orgao_autuador: "DETRAN-XX",
    data_infracao: "2026-10-01",
    data_emissao: "2026-10-10",
    codigo_infracao: "745-50",
    descricao: null,
    valor_centavos: 19523,
    local: null,
    prazo_defesa: "2026-11-27",
    tipo_documento: "autuacao",
  };

  it("com o heurístico, todas as afirmações citam ids válidos e nada é omitido", async () => {
    const { resposta } = await explicarCaso(c, criarClienteHeuristico(), "2026-11-13", base);
    if (!resposta.ok) throw new Error("falhou");
    expect(resposta.afirmacoes_omitidas).toBe(0);
    const ids = new Set(base.entradas.filter((e) => e.status === "verificado_fonte").map((e) => e.id));
    for (const sec of Object.values(resposta.explicacao)) for (const a of sec) for (const id of a.base_ids) expect(ids.has(id)).toBe(true);
    expect(resposta.fontes.some((f) => f.id === "geral.orientacao.golpe")).toBe(true);
  });

  it("omite afirmações inventadas mesmo depois da segunda tentativa", async () => {
    let chamadas = 0;
    const mentiroso: ClienteLLM = {
      nome: "mentiroso",
      classificar: async () => ({ tipo: "notificacao_autuacao", motivo: "" }),
      extrair: async () => {
        throw new Error("não usado");
      },
      classificarEExtrair: async () => {
        throw new Error("não usado");
      },
      explicar: async () => {
        chamadas++;
        return {
          o_que_e: [
            { texto: "Esta é uma notificação de autuação.", base_ids: ["transito.auto_infracao.o_que_e"] },
            { texto: "Pelo art. 999 você tem 45 dias.", base_ids: ["transito.auto_infracao.o_que_e"] },
          ],
          opcoes: [{ texto: "Você deve pagar logo.", base_ids: ["transito.defesa_autuacao.prazo_minimo"] }],
          quando_buscar_ajuda: [],
        };
      },
    };
    const { resposta } = await explicarCaso(c, mentiroso, "2026-11-13", base);
    if (!resposta.ok) throw new Error("falhou");
    expect(chamadas).toBe(2);
    expect(resposta.afirmacoes_omitidas).toBe(2);
    expect(resposta.explicacao.o_que_e.map((a) => a.texto)).toEqual(["Esta é uma notificação de autuação."]);
    expect(resposta.explicacao.opcoes).toHaveLength(0);
    // garantias mínimas de "quando buscar ajuda" vindas da base
    expect(resposta.explicacao.quando_buscar_ajuda.map((a) => a.base_ids[0])).toEqual(["geral.orientacao.procurar_orgao", "geral.orientacao.profissional"]);
  });

  it("sem cobertura na base, responde 'não tenho informação verificada'", async () => {
    const vazio: ClienteLLM = { ...criarClienteHeuristico(), explicar: async () => ({ o_que_e: [], opcoes: [], quando_buscar_ajuda: [] }) };
    const { resposta } = await explicarCaso(c, vazio, "2026-11-13", base);
    if (!resposta.ok) throw new Error("falhou");
    expect(resposta.sem_cobertura).toBe(true);
    expect(resposta.explicacao.o_que_e[0].texto).toMatch(/Não tenho informação verificada/);
  });
});

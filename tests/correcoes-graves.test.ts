/**
 * Correções de severidade alta da auditoria (Etapa 0), cada uma com o teste que reproduz o problema.
 * Ver docs/auditoria.md, seção 8.
 */
import { describe, expect, it } from "vitest";
import { carregarBase } from "@/lib/knowledge/base";
import { criarClienteHeuristico } from "@/lib/llm/heuristico";
import type { ClienteLLM, EntradaExplicar } from "@/lib/llm/tipos";
import { explicarCaso } from "@/lib/pipeline/explicar";
import { redigir } from "@/lib/pipeline/redact";
import { numerosDe, verificarAfirmacao } from "@/lib/pipeline/verifyClaims";
import type { CamposConfirmados } from "@/lib/schemas";

const base = carregarBase();

const confirmados = (p: Partial<CamposConfirmados> = {}): CamposConfirmados => ({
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

describe("(i) PII não pode chegar ao LLM pelos campos que o usuário confirma/corrige", () => {
  it("campos digitados com CPF, nome rotulado e e-mail são mascarados antes da explicação", async () => {
    let recebido: EntradaExplicar | null = null;
    const espiao: ClienteLLM = {
      ...criarClienteHeuristico(),
      explicar: async (e) => {
        recebido = e;
        return { o_que_e: [], opcoes: [], quando_buscar_ajuda: [] };
      },
    };
    await explicarCaso(
      confirmados({
        local: "Em frente à casa do proprietário, CPF 529.982.247-25",
        descricao: "Nome: Joana Prado Vieira, contato joana@exemplo.com",
        orgao_autuador: "DETRAN-XX placa ABC1D23",
      }),
      espiao,
      "2026-11-13",
      base,
    );
    const enviado = JSON.stringify(recebido);
    expect(enviado).not.toContain("529.982.247-25");
    expect(enviado).not.toContain("Joana");
    expect(enviado).not.toContain("joana@exemplo.com");
    expect(enviado).not.toContain("ABC1D23");
  });
});

describe("(ii) data montada pelo LLM não pode passar pelo verificador", () => {
  const caso = numerosDe("hoje 13/11/2026; data da infração 01/10/2026; data limite 27/11/2026; valor R$ 195,23");
  const recuperadas = new Map(base.entradas.map((e) => [e.id, e]));
  const id = "transito.defesa_autuacao.prazo_minimo";

  it("rejeita uma data que não está nos dados do caso, mesmo se dia, mês e ano aparecem separados em outras datas", () => {
    // 10, 11 e 2026 existem no caso (em 01/10, 13/11, 2026), mas a data 10/11/2026 não
    expect(verificarAfirmacao({ texto: "O prazo termina em 10/11/2026.", base_ids: [id] }, recuperadas, caso)).toBe("numero_sem_fonte");
  });
  it("aceita uma data que está exatamente nos dados do caso", () => {
    expect(verificarAfirmacao({ texto: "A data limite impressa é 27/11/2026.", base_ids: [id] }, recuperadas, caso)).toBeNull();
  });
});

describe("(i) PII estruturada que escapava da redação (sondagem da auditoria)", () => {
  const vazou = (texto: string, dado: string) => redigir(texto).texto.toUpperCase().replace(/\s/g, "").includes(dado.toUpperCase().replace(/\s/g, ""));

  it("placa em minúsculas", () => {
    expect(vazou("veículo bra2e19 estacionado", "bra2e19")).toBe(false);
    expect(vazou("placa abc-1234", "abc-1234")).toBe(false);
  });
  it("CPF quebrado em duas linhas pelo OCR", () => {
    const t = redigir("CPF 529.982.\n247-25").texto;
    expect(t).not.toMatch(/247-25|529\.982/);
  });
  it("agência e conta bancária", () => {
    expect(vazou("Ag 1234 Conta 56789-0", "56789-0")).toBe(false);
    expect(vazou("Agência: 0001 C/C: 1234567-8", "1234567-8")).toBe(false);
  });
  it("chave Pix aleatória (formato UUID) inteira", () => {
    const t = redigir("chave pix 123e4567-e89b-12d3-a456-426614174000").texto;
    expect(t).not.toMatch(/123e4567|e89b|a456/i);
  });
  it("número de processo no padrão CNJ inteiro", () => {
    const t = redigir("Processo nº 0001234-56.2026.8.26.0100").texto;
    expect(t).not.toMatch(/0001234|26\.0100/);
  });
  it("não mascara datas, valores e códigos de infração usados no cálculo", () => {
    const t = "Data 15/03/2026, valor R$ 195,23, código 745-50, km 23,4";
    expect(redigir(t).texto).toBe(t);
  });
});

describe("base: entradas com dúvida sobre contagem de prazo foram rebaixadas (seção 8 do pedido)", () => {
  it("expedição (art. 281) e segunda instância (art. 288) estão a_verificar e não alimentam regras", () => {
    for (const id of ["transito.autuacao.prazo_expedicao", "transito.recurso_penalidade.segunda_instancia"]) {
      expect(base.porId.get(id)?.status).toBe("a_verificar");
    }
  });
});

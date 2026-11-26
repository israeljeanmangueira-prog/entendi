import { describe, expect, it } from "vitest";
import type { CamposNormalizados } from "@/lib/schemas";
import { carregarBase } from "@/lib/knowledge/base";
import { normalizarExtracao, rebaixarPorQualidadeOCR } from "@/lib/pipeline/extract";
import { alertasDeRegras, validarCampos } from "@/lib/pipeline/validate";
import {
  cnhValida,
  cnpjValido,
  codigoInfracaoFormatoValido,
  cpfValido,
  renavamValido,
  valorParaCentavos,
} from "@/lib/pipeline/validadores";
import type { CamposConfirmados, ExtracaoLLM } from "@/lib/schemas";

const base = carregarBase();

describe("dígitos verificadores", () => {
  it("CPF", () => {
    expect(cpfValido("529.982.247-25")).toBe(true);
    expect(cpfValido("529.982.247-26")).toBe(false);
    expect(cpfValido("111.111.111-11")).toBe(false);
  });
  it("CNPJ", () => {
    expect(cnpjValido("11.222.333/0001-81")).toBe(true);
    expect(cnpjValido("11.222.333/0001-82")).toBe(false);
  });
  it("CNH e RENAVAM", () => {
    expect(cnhValida("72958950650")).toBe(true);
    expect(cnhValida("72958950651")).toBe(false);
    expect(renavamValido("82169149859")).toBe(true);
    expect(renavamValido("82169149850")).toBe(false);
  });
});

describe("formatos", () => {
  it("código de infração", () => {
    for (const c of ["501-00", "745-50", "7455-0", "50100"]) expect(codigoInfracaoFormatoValido(c)).toBe(true);
    for (const c of ["5-0", "ABC-12", "123456-7"]) expect(codigoInfracaoFormatoValido(c)).toBe(false);
  });
  it("valor em reais", () => {
    expect(valorParaCentavos("R$ 195,23")).toBe(19523);
    expect(valorParaCentavos("R$ 2.934,70")).toBe(293470);
    expect(valorParaCentavos("88,38")).toBe(8838);
    expect(valorParaCentavos("sem valor")).toBeNull();
  });
});

const campoLLM = (valor: string | null, trecho: string | null, conf = 0.95) => ({ valor, confianca: conf, trecho_origem: trecho });
const texto = `NOTIFICAÇÃO DE AUTUAÇÃO
Órgão autuador: DETRAN-XX
Data da infração: 01/10/2026
Data de emissão: 10/10/2026
Código: 745-50
Valor: R$ 195,23
Prazo para defesa prévia: 27/11/2026`;

function extracao(over: Partial<ExtracaoLLM> = {}): ExtracaoLLM {
  return {
    orgao_autuador: campoLLM("DETRAN-XX", "Órgão autuador: DETRAN-XX"),
    data_infracao: campoLLM("01/10/2026", "Data da infração: 01/10/2026"),
    data_emissao: campoLLM("10/10/2026", "Data de emissão: 10/10/2026"),
    codigo_infracao: campoLLM("745-50", "Código: 745-50"),
    descricao: campoLLM(null, null, 0),
    valor: campoLLM("R$ 195,23", "Valor: R$ 195,23"),
    local: campoLLM(null, null, 0),
    prazo_defesa: campoLLM("27/11/2026", "Prazo para defesa prévia: 27/11/2026"),
    tipo_documento: { valor: "autuacao", confianca: 0.95, trecho_origem: "NOTIFICAÇÃO DE AUTUAÇÃO" },
    ...over,
  };
}

describe("normalização e validação dos campos", () => {
  it("normaliza datas e valor e marca ausentes", () => {
    const c = normalizarExtracao(extracao(), texto);
    expect(c.data_infracao.valor).toBe("2026-10-01");
    expect(c.valor.valor).toBe("19523");
    expect(c.descricao.status).toBe("ausente");
    expect(c.prazo_defesa.status).toBe("ok");
  });
  it("derruba a confiança quando o trecho citado não existe no texto (alucinação)", () => {
    const c = normalizarExtracao(extracao({ codigo_infracao: campoLLM("605-03", "Código: 605-03") }), texto);
    expect(c.codigo_infracao.confianca).toBeLessThanOrEqual(0.3);
    expect(c.codigo_infracao.status).toBe("baixa_confianca");
  });
  it("marca datas incoerentes", () => {
    const c = validarCampos(
      normalizarExtracao(extracao({ data_infracao: campoLLM("20/10/2026", "20/10/2026") }), texto + "\n20/10/2026"),
      "2026-11-13",
    );
    expect(c.data_infracao.status).toBe("inconsistente");
    expect(c.data_emissao.status).toBe("inconsistente");
  });
  it("marca data no futuro e código fora do formato", () => {
    const t = texto + "\n01/01/2027\nCódigo: 99";
    const c = validarCampos(
      normalizarExtracao(
        extracao({ data_infracao: campoLLM("01/01/2027", "01/01/2027"), codigo_infracao: campoLLM("99", "Código: 99") }),
        t,
      ),
      "2026-11-13",
    );
    expect(c.data_infracao.status).toBe("inconsistente");
    expect(c.codigo_infracao.status).toBe("inconsistente");
  });
});

describe("alertas de regras (só com base verificada)", () => {
  const conf: CamposConfirmados = {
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
  it("reconhece valor básico da lei", () => {
    const a = alertasDeRegras(conf, base);
    expect(a.map((x) => x.codigo)).toContain("valor_corresponde_gravidade");
    expect(a.find((x) => x.codigo === "valor_corresponde_gravidade")!.mensagem).toMatch(/grave/);
  });
  it("aponta prazo de defesa menor que 30 dias da emissão", () => {
    const a = alertasDeRegras({ ...conf, prazo_defesa: "2026-10-25" }, base);
    expect(a.map((x) => x.codigo)).toContain("prazo_defesa_menor_que_minimo");
  });
  it("com a regra de expedição em a_verificar (auditoria 2026-11-25), não gera o alerta", () => {
    const a = alertasDeRegras({ ...conf, data_infracao: "2026-08-01" }, base);
    expect(a.map((x) => x.codigo)).not.toContain("emissao_distante_da_infracao");
  });
  it("quando a regra de expedição voltar a ser verificada, aponta a emissão distante sem concluir nada", () => {
    const entradas = base.entradas.map((e) => (e.id === "transito.autuacao.prazo_expedicao" ? { ...e, status: "verificado_fonte" as const } : e));
    const baseVerificada = { entradas, porId: new Map(entradas.map((e) => [e.id, e])) };
    const a = alertasDeRegras({ ...conf, data_infracao: "2026-08-01" }, baseVerificada);
    const al = a.find((x) => x.codigo === "emissao_distante_da_infracao")!;
    expect(al.mensagem).toMatch(/advogado ou despachante/);
    expect(al.mensagem).not.toMatch(/inválid|nul[ao]|cancel/i);
  });
  it("valor fora da tabela básica gera aviso de não verificado", () => {
    const a = alertasDeRegras({ ...conf, valor_centavos: 123456 }, base);
    expect(a.map((x) => x.codigo)).toContain("valor_fora_da_tabela_basica");
  });
});

describe("qualidade do OCR rebaixa campos (evita erro silencioso)", () => {
  const campo = (valor: string, trecho: string) => ({ valor, original: valor, confianca: 0.9, trecho_origem: trecho, status: "ok" as const, motivos: [] as string[] });
  const montar = () =>
    ({
      descricao: campo("peixar de dar passagem", "Descrição: peixar de dar passagem"),
      local: campo("Rua XV", "Local: Rua XV"),
      tipo_documento: campo("autuacao", "NOTIFICAÇÃO DE AUTUAÇÃO"),
    }) as unknown as CamposNormalizados;

  it("campo vindo de linha mal lida vai para conferência; o resto fica ok", () => {
    const c = rebaixarPorQualidadeOCR(montar(), {
      confianca: 0.9,
      linhasMascaradas: ["NOTIFICAÇÃO DE AUTUAÇÃO", "Descrição: peixar de dar passagem", "Local: Rua XV"],
      confiancasLinhas: [0.95, 0.78, 0.96],
    });
    expect(c.descricao.status).toBe("baixa_confianca");
    expect(c.local.status).toBe("ok");
  });
  it("foto ruim (média baixa): todos os campos vão para conferência, menos o tipo", () => {
    const c = rebaixarPorQualidadeOCR(montar(), { confianca: 0.76, linhasMascaradas: [], confiancasLinhas: [] });
    expect(c.descricao.status).toBe("baixa_confianca");
    expect(c.local.status).toBe("baixa_confianca");
    expect(c.tipo_documento.status).toBe("ok");
  });
});

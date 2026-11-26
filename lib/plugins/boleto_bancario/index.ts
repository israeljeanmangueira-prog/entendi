/**
 * Plugin: boleto de cobrança (VERDE). Tudo o que importa vem do código: dígitos verificadores, banco,
 * valor e vencimento pelo fator (especificação BCB/FEBRABAN, ver lib/documentos/febraban.ts).
 * O texto impresso só serve para COMPARAR com o código (golpe do boleto adulterado).
 * Não usa LLM. Não afirma quem é o beneficiário legítimo: mostra o que consta.
 */
import { dataValida, diferencaDias, formatarBR } from "@/lib/calendar/datas";
import { datasDoFator, ehDecodificado, validarCodigo, type Boleto, type ErroCodigo } from "@/lib/documentos/febraban";
import { melhorCodigo, tipoDoCodigo, type CodigoEncontrado } from "@/lib/pipeline/barcode";
import { formatarReais } from "@/lib/pipeline/validadores";
import type { AfirmacaoDocumento, CampoDocumento } from "@/lib/schemas";
import { z } from "zod";
import { afirmacoesDaBase, aposRotulo, campo, dataImpressa, idsDosAchados, valorImpresso, type DadosDocumento } from "../documento";
import type { DocumentPlugin, Finding, ParsedDocument } from "../tipos";

const ROTULO_VALOR = /valor\s+(?:do\s+)?documento|valor\s+cobrado|valor\s+a\s+pagar|\(=\)\s*valor/i;
const ROTULO_VENC = /venc(?:imento|to)?\b/i;
const ROTULO_BENEF = /benefici[aá]rio(?!\s+final)\s*:?/i;
/** "033-7" no topo da ficha de compensação: código do banco com DV (3 dígitos, hífen, 1 dígito ou X) */
const BANCO_IMPRESSO = /(?:^|\s)(\d{3})-[\dXx](?=\s|$)/m;

const soDigitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
/** valores confirmados chegam do navegador: só aceita o formato esperado */
export const centavosOuNull = (s: string | null | undefined) => (s && /^\d{1,12}$/.test(s) ? Number(s) : null);
export const dataOuNull = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && dataValida(s) ? s : null);
const ehBoleto = (c: CodigoEncontrado) => tipoDoCodigo(c) === "boleto";

export function descreverErros(erros: ErroCodigo[]): string {
  return erros
    .map((e) => {
      switch (e.codigo) {
        case "tamanho_invalido":
          return `a linha tem ${e.obtido} números (o esperado é ${e.esperado})`;
        case "dv_campo_invalido":
          return `o dígito verificador do campo ${e.campo} não confere`;
        case "dv_geral_invalido":
          return "o dígito verificador geral não confere";
        case "produto_invalido":
          return "o primeiro número não é 8 (código de arrecadação)";
        case "identificador_valor_invalido":
          return `o terceiro número (${e.obtido}) não é um identificador de valor previsto`;
        case "segmento_invalido":
          return `o segundo número (${e.obtido}) não é um segmento previsto`;
      }
    })
    .join("; ");
}

/** Campos calculados do código (somente leitura). */
function camposDoCodigo(b: Boleto | null): Record<string, CampoDocumento> {
  return {
    banco_codigo: campo("Banco (pelo código)", "digitos", "codigo", b?.banco ?? null),
    valor_codigo: campo("Valor (pelo código)", "centavos", "codigo", b?.valorCentavos != null ? String(b.valorCentavos) : null, {
      motivos: b && b.valorCentavos === null ? ["O valor no código está zerado."] : [],
    }),
    vencimento_codigo: campo("Vencimento (pelo fator do código)", "data", "codigo", b?.vencimento ?? null, {
      motivos: b && b.fator === 0 ? ["Fator 0000: o código não traz vencimento."] : [],
    }),
  };
}

/**
 * Análise pura, usada antes e depois da confirmação. `linha` é a linha digitável (ou código de barras) e
 * `linhaImpressa`, se houver, a do texto quando difere da lida no código de barras.
 */
export function analisarBoleto(v: Record<string, string | null>, hoje: string, origemLinha: "texto" | "confirmada" = "confirmada", etapaLeitura = false) {
  // linha só lida pelo OCR (antes da confirmação): DV que não confere é mais provável erro de leitura que fraude
  const leituraIncerta = origemLinha === "texto";
  const achados: Finding[] = [];
  const linha = soDigitos(v.linha_digitavel);
  const r = linha ? validarCodigo(linha, hoje) : null;
  let b = r && ehDecodificado(r) && r.tipo === "boleto" ? r : null;
  // o fator se repete a cada 9.000 dias: se a data impressa é uma das datas possíveis, ela decide o ciclo
  const impressoVenc = dataOuNull(v.vencimento_impresso);
  if (b && impressoVenc && b.vencimento !== impressoVenc) {
    const c = datasDoFator(b.fator).find((x) => x.data === impressoVenc);
    if (c) b = { ...b, vencimento: c.data, cicloFator: c.ciclo };
  }
  if (!linha) {
    achados.push({ code: "sem_linha", severity: "atencao", message: "Não encontrei a linha digitável. Digite-a para o Entendi conferir.", fieldRefs: ["linha_digitavel"], base_ids: [] });
  } else if (r && ehDecodificado(r) && r.tipo !== "boleto") {
    achados.push({ code: "tipo_errado", severity: "atencao", message: "Esta linha é de um documento de arrecadação (começa com 8), não de um boleto bancário.", fieldRefs: ["linha_digitavel"], base_ids: [] });
  } else if (r && !r.valido) {
    const tamanho = r.erros.some((e) => e.codigo === "tamanho_invalido");
    achados.push({
      code: tamanho ? "tamanho_incorreto" : "dv_invalido",
      severity: leituraIncerta ? "atencao" : "alerta",
      message: leituraIncerta
        ? `Não consegui ler a linha digitável com certeza (${descreverErros(r.erros)}). Confira os números com o papel.`
        : `A linha digitável não confere: ${descreverErros(r.erros)}.`,
      fieldRefs: ["linha_digitavel"],
      base_ids: ["pagamentos.orientacao.codigo_nao_confere"],
    });
  }
  const impressa = soDigitos(v.linha_impressa);
  if (b && impressa && impressa !== linha) {
    const ri = validarCodigo(impressa, hoje);
    const mesmo = ehDecodificado(ri) && ri.codigoBarras === b.codigoBarras;
    if (!mesmo) {
      achados.push({
        code: "linha_diferente_do_codigo",
        severity: "alerta",
        message: "A linha digitável impressa é diferente da que está no código de barras.",
        fieldRefs: ["linha_digitavel", "linha_impressa"],
        base_ids: ["pagamentos.orientacao.divergencia"],
      });
    }
  }
  if (b) {
    if (b.moeda !== "9") {
      achados.push({ code: "moeda", severity: "info", message: `O código da moeda é ${b.moeda}; no padrão do Banco Central, 9 indica real.`, fieldRefs: ["linha_digitavel"], base_ids: ["pagamentos.boleto.linha_digitavel"] });
    }
    const vi = centavosOuNull(v.valor_impresso);
    if (vi !== null && b.valorCentavos !== null && vi !== b.valorCentavos) {
      achados.push({
        code: "valor_divergente",
        severity: etapaLeitura ? "atencao" : "alerta",
        message: `O valor no código (${formatarReais(b.valorCentavos)}) é diferente do valor impresso (${formatarReais(vi)}).`,
        fieldRefs: ["valor_codigo", "valor_impresso"],
        base_ids: ["pagamentos.orientacao.divergencia"],
      });
    }
    const di = dataOuNull(v.vencimento_impresso);
    if (di && b.vencimento && di !== b.vencimento) {
      achados.push({
        code: "vencimento_divergente",
        severity: etapaLeitura ? "atencao" : "alerta",
        message: `O vencimento pelo código (${formatarBR(b.vencimento)}) é diferente do vencimento impresso (${formatarBR(di)}).`,
        fieldRefs: ["vencimento_codigo", "vencimento_impresso"],
        base_ids: ["pagamentos.orientacao.divergencia"],
      });
    }
    const bi = soDigitos(v.banco_impresso);
    if (bi.length === 3 && bi !== b.banco) {
      achados.push({
        code: "banco_divergente",
        severity: etapaLeitura ? "atencao" : "alerta",
        message: `O banco no código (${b.banco}) é diferente do banco impresso no documento (${bi}).`,
        fieldRefs: ["banco_codigo", "banco_impresso"],
        base_ids: ["pagamentos.orientacao.divergencia"],
      });
    }
    if (b.fator === 0) {
      achados.push({ code: "sem_fator", severity: "info", message: "O código não traz data de vencimento (fator 0000).", fieldRefs: ["vencimento_codigo"], base_ids: ["pagamentos.boleto.sem_fator"] });
    }
    const venc = b.vencimento ?? di;
    if (venc && diferencaDias(venc, hoje) > 0) {
      achados.push({ code: "vencido", severity: "atencao", message: `A data de vencimento (${formatarBR(venc)}) já passou.`, fieldRefs: [b.vencimento ? "vencimento_codigo" : "vencimento_impresso"], base_ids: ["pagamentos.orientacao.vencido"] });
    }
  }
  return { boleto: b, resultado: r, achados };
}

function afirmacoesBoleto(b: Boleto | null, v: Record<string, string | null>, achados: Finding[], base: Parameters<typeof afirmacoesDaBase>[0]): AfirmacaoDocumento[] {
  const af: AfirmacaoDocumento[] = [];
  af.push(...afirmacoesDaBase(base, ["pagamentos.boleto.linha_digitavel"]));
  if (b) {
    af.push({ texto: `Banco indicado no código: ${b.banco}.`, tipo: "campo", ref: "banco_codigo" });
    af.push(
      b.valorCentavos !== null
        ? { texto: `Valor indicado no código: ${formatarReais(b.valorCentavos)}.`, tipo: "campo", ref: "valor_codigo" }
        : { texto: "O código não traz valor (o campo do valor está zerado).", tipo: "campo", ref: "valor_codigo" },
    );
    if (b.vencimento) {
      af.push({ texto: `Vencimento calculado pelo fator ${String(b.fator).padStart(4, "0")}: ${formatarBR(b.vencimento)}.`, tipo: "calculo", ref: "vencimento_codigo" });
      af.push(...afirmacoesDaBase(base, ["pagamentos.boleto.fator_vencimento"]));
    }
  }
  if (v.beneficiario) af.push({ texto: `Beneficiário, como consta no documento: ${v.beneficiario}.`, tipo: "campo", ref: "beneficiario" });
  af.push(...afirmacoesDaBase(base, [...idsDosAchados(achados), "pagamentos.orientacao.conferir_beneficiario"]));
  return af;
}

const EsquemaDados = z.custom<DadosDocumento>((v) => typeof v === "object" && v !== null && "campos" in v);

export const pluginBoleto: DocumentPlugin<DadosDocumento, Record<string, string | null>> = {
  id: "boleto_bancario",
  name: "Boleto bancário",
  risk: "verde",
  version: "1.0.0",
  classifySignals: [
    { id: "codigo_boleto", codigo: "boleto", peso: 2 },
    { id: "ficha_compensacao", padrao: /ficha\s+de\s+compensacao|nosso\s+numero|linha\s+digitavel/, peso: 1 },
  ],
  extractSchema: EsquemaDados,

  async extract(ctx: ParsedDocument) {
    const boletos = ctx.codigos.filter(ehBoleto);
    const temSinalTexto = /ficha\s+de\s+compensa[cç][aã]o|nosso\s+n[uú]mero|linha\s+digit[aá]vel/i.test(ctx.ocr.texto);
    if (boletos.length === 0 && !temSinalTexto) {
      return { reconhecido: false, tipo: "outro", motivo: "sem código de boleto", dados: null, origemCampos: {} };
    }
    const principal = melhorCodigo(boletos);
    const linha = principal ? (ehDecodificado(principal.resultado) ? principal.resultado.linhaDigitavel : principal.digitos) : null;
    // linha do TEXTO, quando o código de barras foi lido da imagem e a impressa é outra
    // só linha impressa VÁLIDA: OCR que leu errado não vira "adulteração" (quem adultera calcula DVs válidos)
    const doTexto = boletos.find((c) => c.fonte === "texto" && c.resultado.valido && c !== principal);
    const impressa = principal?.fonte === "imagem" && doTexto && ehDecodificado(doTexto.resultado) ? doTexto.resultado.linhaDigitavel : null;

    // leitura LOCAL dos valores impressos (nada sai do servidor): o texto mascarado esconderia números úteis
    const texto = ctx.ocr.texto;
    const valor = valorImpresso(texto, ROTULO_VALOR);
    const venc = dataImpressa(texto, ROTULO_VENC);
    const banco = BANCO_IMPRESSO.exec(texto);
    const benef = aposRotulo(texto, ROTULO_BENEF, /\S[^\n]{2,90}/);
    const nomeBenef = benef ? benef.bruto.trim() : null;

    const valores: Record<string, string | null> = {
      linha_digitavel: linha,
      linha_impressa: impressa,
      valor_impresso: valor ? String(valor.centavos) : null,
      vencimento_impresso: venc?.iso ?? null,
      banco_impresso: banco?.[1] ?? null,
      beneficiario: nomeBenef,
    };
    const { boleto, resultado } = analisarBoleto(valores, ctx.hoje, principal?.fonte === "texto" ? "texto" : "confirmada", true);
    const fonteLinha: CampoDocumento["fonte"] = principal?.fonte === "imagem" ? "codigo" : principal?.fonte === "usuario" ? "usuario" : "texto";
    const campos: Record<string, CampoDocumento> = {
      linha_digitavel: campo("Linha digitável", "digitos", fonteLinha, linha, {
        confianca: principal?.fonte === "imagem" || principal?.fonte === "usuario" ? 1 : 0.85,
        status: !linha ? "ausente" : resultado?.valido ? "ok" : "inconsistente",
        motivos: resultado && !resultado.valido ? [descreverErros(resultado.erros)] : [],
        editavel: true,
      }),
      ...(impressa ? { linha_impressa: campo("Linha digitável impressa", "digitos", "texto", impressa, { confianca: 0.85, editavel: true }) } : {}),
      ...camposDoCodigo(boleto),
      valor_impresso: campo("Valor impresso", "centavos", "texto", valores.valor_impresso, { trecho_origem: valor?.trecho ?? null }),
      vencimento_impresso: campo("Vencimento impresso", "data", "texto", valores.vencimento_impresso, { trecho_origem: venc?.trecho ?? null }),
      banco_impresso: campo("Banco impresso", "digitos", "texto", valores.banco_impresso),
      beneficiario: campo("Beneficiário (como consta)", "texto", "texto", nomeBenef, { trecho_origem: benef?.trecho ?? null }),
    };
    return {
      reconhecido: true,
      tipo: "boleto",
      motivo: principal ? `código ${principal.fonte === "imagem" ? "lido da imagem" : "lido do texto"}` : "sinais de boleto no texto",
      dados: { tipo: "boleto", descricao_tipo: "Boleto bancário", campos, tem_pix: ctx.temPix },
      origemCampos: Object.fromEntries(Object.keys(campos).map((k) => [k, "regras" as const])),
    };
  },

  validate(data, ctx) {
    const v = Object.fromEntries(Object.entries(data.campos).map(([k, c]) => [k, c.valor]));
    return analisarBoleto(v, ctx.hoje, data.campos.linha_digitavel?.fonte === "texto" ? "texto" : "confirmada", true).achados;
  },

  explicarDocumento(_tipo, confirmados, { hoje, base }) {
    const { boleto, resultado, achados } = analisarBoleto(confirmados, hoje);
    const linha = soDigitos(confirmados.linha_digitavel) || null;
    const campos: Record<string, CampoDocumento> = {
      linha_digitavel: campo("Linha digitável", "digitos", "usuario", boleto?.linhaDigitavel ?? linha, {
        confianca: 1,
        status: !linha ? "ausente" : resultado?.valido ? "ok" : "inconsistente",
        editavel: false,
      }),
      ...camposDoCodigo(boleto),
    };
    for (const [k, rot, fmt] of [
      ["valor_impresso", "Valor impresso", "centavos"],
      ["vencimento_impresso", "Vencimento impresso", "data"],
      ["banco_impresso", "Banco impresso", "digitos"],
      ["beneficiario", "Beneficiário (como consta)", "texto"],
    ] as const) {
      const val = fmt === "data" ? dataOuNull(confirmados[k]) : fmt === "centavos" ? (centavosOuNull(confirmados[k])?.toString() ?? null) : confirmados[k];
      if (val) campos[k] = campo(rot, fmt, "usuario", val, { confianca: 1, editavel: false });
    }
    return { campos, achados, afirmacoes: afirmacoesBoleto(boleto, confirmados, achados, base) };
  },

  knowledgeQuery: () => ({ dominio: "pagamentos", tipo_documento: "boleto" }),
  explainConstraints: { secoes: ["afirmacoes"], maxPorSecao: 12 },
  renderTemplate: () => [],
  evalFixtures: "eval/boleto",
};

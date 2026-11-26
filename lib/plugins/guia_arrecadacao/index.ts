/**
 * Plugin: guia de arrecadação / conta de convênio (código que começa com 8). VERDE: segmento, identificador
 * de valor, DVs (módulo 10 ou 11), valor e possível data vêm do código (FEBRABAN, layout v08).
 * O tipo (DARF, DAS, GPS…) vem de sinais do texto. Sem conteúdo revisado sobre os tributos: o app só
 * descreve os campos e marca "tipo reconhecido sem base". NUNCA calcula juros nem multa de mora.
 */
import { diferencaDias, formatarBR } from "@/lib/calendar/datas";
import { ehDecodificado, validarCodigo, validarLinhaArrecadacao, validarLinhaBoleto, type Arrecadacao } from "@/lib/documentos/febraban";
import { melhorCodigo, tipoDoCodigo, type CodigoEncontrado } from "@/lib/pipeline/barcode";
import { normalizarTexto } from "@/lib/pipeline/extract";
import { formatarReais } from "@/lib/pipeline/validadores";
import type { AfirmacaoDocumento, CampoDocumento } from "@/lib/schemas";
import { z } from "zod";
import { centavosOuNull, dataOuNull, descreverErros } from "../boleto_bancario";
import { afirmacoesDaBase, campo, dataImpressa, idsDosAchados, valorImpresso, type DadosDocumento } from "../documento";
import type { DocumentPlugin, Finding, ParsedDocument } from "../tipos";

/** Tipos por sinais (texto normalizado: sem acento, minúsculo). A ordem resolve empates. */
export const TIPOS_GUIA: { id: string; nome: string; padrao: RegExp; tributo: boolean }[] = [
  { id: "darf", nome: "DARF", padrao: /\bdarf\b|documento de arrecadacao de receitas federais/, tributo: true },
  { id: "das", nome: "DAS (Simples Nacional)", padrao: /documento de arrecadacao do simples nacional|\bdas\b[^\n]{0,60}simples nacional|simples nacional[^\n]{0,60}\bdas\b/, tributo: true },
  { id: "gps", nome: "GPS (Previdência Social)", padrao: /guia da previdencia social|\bgps\b/, tributo: true },
  { id: "gnre", nome: "GNRE", padrao: /\bgnre\b|guia nacional de recolhimento de tributos estaduais/, tributo: true },
  { id: "fgts", nome: "Guia do FGTS", padrao: /\bfgts\b/, tributo: true },
  { id: "iptu", nome: "IPTU", padrao: /\biptu\b/, tributo: true },
  { id: "ipva", nome: "IPVA", padrao: /\bipva\b/, tributo: true },
  { id: "dae", nome: "DAE (documento de arrecadação estadual)", padrao: /\bdae\b|documento de arrecadacao estadual/, tributo: true },
];

export function tipoDaGuia(texto: string): (typeof TIPOS_GUIA)[number] | null {
  const t = normalizarTexto(texto);
  return TIPOS_GUIA.find((g) => g.padrao.test(t)) ?? null;
}

const ROTULO_VALOR = /valor\s+(?:total|a\s+pagar|do\s+documento|cobrado|principal)|total\s+a\s+(?:pagar|recolher)|\bvalor\b/i;
const ROTULO_VENC = /venc(?:imento|to)?\b|pagar\s+at[eé]|data\s+limite/i;

const soDigitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
const ehArrecadacao = (c: CodigoEncontrado) => tipoDoCodigo(c) === "arrecadacao";
/** segmentos de concessionárias: um tributo não deveria vir com eles */
const SEGMENTOS_CONCESSIONARIA = new Set(["2", "3", "4"]);

function camposDoCodigo(a: Arrecadacao | null): Record<string, CampoDocumento> {
  return {
    segmento_codigo: campo("Segmento (pelo código)", "texto", "codigo", a ? `${a.segmento} — ${a.descricaoSegmento ?? "não previsto"}` : null),
    valor_codigo: campo("Valor (pelo código)", "centavos", "codigo", a?.valorCentavos != null ? String(a.valorCentavos) : null, {
      motivos: a && !a.valorEfetivo ? ["O código traz quantidade de moeda ou valor de referência, não o valor em reais."] : [],
    }),
    empresa_codigo: campo("Identificação do órgão ou empresa (pelo código)", "digitos", "codigo", a?.empresa ?? null),
    data_no_codigo: campo("Possível vencimento no código", "data", "codigo", a?.possivelDataNoCampoLivre ?? null, {
      motivos: a?.possivelDataNoCampoLivre ? ["A especificação permite (não obriga) uma data no início do campo livre."] : [],
    }),
  };
}

export function analisarGuia(v: Record<string, string | null>, hoje: string, origemLinha: "texto" | "confirmada" = "confirmada", etapaLeitura = false) {
  const achados: Finding[] = [];
  const leituraIncerta = origemLinha === "texto";
  const linha = soDigitos(v.linha_digitavel);
  // 44/48: código ou linha de arrecadação. 47 só é "boleto" se for um boleto VÁLIDO; senão é guia lida com dígito a menos
  const r = !linha ? null : linha.length === 44 || linha.length === 48 || (linha.length === 47 && validarLinhaBoleto(linha, hoje).valido) ? validarCodigo(linha, hoje) : validarLinhaArrecadacao(linha);
  const a = r && ehDecodificado(r) && r.tipo === "arrecadacao" ? r : null;
  if (!linha) {
    achados.push({ code: "sem_linha", severity: "atencao", message: "Não encontrei o código da guia. Digite os números para o Entendi conferir.", fieldRefs: ["linha_digitavel"], base_ids: [] });
  } else if (r && ehDecodificado(r) && r.tipo !== "arrecadacao") {
    achados.push({ code: "tipo_errado", severity: "atencao", message: "Esta linha é de um boleto bancário, não de uma guia de arrecadação.", fieldRefs: ["linha_digitavel"], base_ids: [] });
  } else if (r && !r.valido) {
    const tamanho = r.erros.some((e) => e.codigo === "tamanho_invalido");
    achados.push({
      code: tamanho ? "tamanho_incorreto" : "dv_invalido",
      severity: leituraIncerta ? "atencao" : "alerta",
      message: leituraIncerta
        ? `Não consegui ler o código da guia com certeza (${descreverErros(r.erros)}). Confira os números com o papel.`
        : `O código da guia não confere: ${descreverErros(r.erros)}.`,
      fieldRefs: ["linha_digitavel"],
      base_ids: ["pagamentos.orientacao.codigo_nao_confere"],
    });
  }
  const impressa = soDigitos(v.linha_impressa);
  if (a && impressa && impressa !== linha) {
    const ri = validarCodigo(impressa, hoje);
    if (!(ehDecodificado(ri) && ri.codigoBarras === a.codigoBarras)) {
      achados.push({ code: "linha_diferente_do_codigo", severity: "alerta", message: "Os números impressos são diferentes dos que estão no código de barras.", fieldRefs: ["linha_digitavel", "linha_impressa"], base_ids: ["pagamentos.orientacao.divergencia"] });
    }
  }
  if (a) {
    if (!a.valorEfetivo) {
      achados.push({ code: "valor_referencia", severity: "info", message: "O código traz quantidade de moeda ou valor de referência, não o valor em reais.", fieldRefs: ["valor_codigo"], base_ids: ["pagamentos.arrecadacao.estrutura"] });
    }
    const vi = centavosOuNull(v.valor_impresso);
    if (vi !== null && a.valorCentavos !== null && vi !== a.valorCentavos) {
      achados.push({
        code: "valor_divergente",
        severity: etapaLeitura ? "atencao" : "alerta",
        message: `O valor no código (${formatarReais(a.valorCentavos)}) é diferente do valor impresso (${formatarReais(vi)}).`,
        fieldRefs: ["valor_codigo", "valor_impresso"],
        base_ids: ["pagamentos.orientacao.divergencia"],
      });
    }
    const tipo = TIPOS_GUIA.find((g) => g.nome === v.tipo_guia);
    if (tipo?.tributo && SEGMENTOS_CONCESSIONARIA.has(a.segmento)) {
      achados.push({
        code: "tipo_incompativel",
        severity: "alerta",
        message: `O documento diz ser ${tipo.nome}, mas o código indica o segmento ${a.segmento} (${a.descricaoSegmento}), que é de concessionárias de serviço.`,
        fieldRefs: ["tipo_guia", "segmento_codigo"],
        base_ids: ["pagamentos.orientacao.divergencia"],
      });
    }
  }
  const venc = dataOuNull(v.vencimento_impresso);
  if (venc && diferencaDias(venc, hoje) > 0) {
    achados.push({ code: "vencida", severity: "atencao", message: `A data de vencimento (${formatarBR(venc)}) já passou.`, fieldRefs: ["vencimento_impresso"], base_ids: ["pagamentos.orientacao.vencido"] });
  }
  return { arrecadacao: a, resultado: r, achados };
}

function afirmacoesGuia(a: Arrecadacao | null, v: Record<string, string | null>, achados: Finding[], base: Parameters<typeof afirmacoesDaBase>[0]): AfirmacaoDocumento[] {
  const af: AfirmacaoDocumento[] = [...afirmacoesDaBase(base, ["pagamentos.arrecadacao.estrutura"])];
  if (v.tipo_guia) af.push({ texto: `O documento se identifica como ${v.tipo_guia}.`, tipo: "campo", ref: "tipo_guia" });
  if (a) {
    af.push({ texto: `Segmento indicado no código: ${a.segmento} (${a.descricaoSegmento ?? "não previsto na especificação"}).`, tipo: "campo", ref: "segmento_codigo" });
    if (a.valorCentavos !== null) af.push({ texto: `Valor indicado no código: ${formatarReais(a.valorCentavos)}.`, tipo: "campo", ref: "valor_codigo" });
  }
  const ids = [...idsDosAchados(achados)];
  if (v.tipo_guia) ids.push("pagamentos.orientacao.tipo_sem_base");
  af.push(...afirmacoesDaBase(base, [...ids, "pagamentos.orientacao.conferir_beneficiario"]));
  return af;
}

const EsquemaDados = z.custom<DadosDocumento>((v) => typeof v === "object" && v !== null && "campos" in v);

export const pluginGuia: DocumentPlugin<DadosDocumento, Record<string, string | null>> = {
  id: "guia_arrecadacao",
  name: "Guia de arrecadação ou conta com código de barras",
  risk: "verde",
  version: "1.0.0",
  classifySignals: [{ id: "codigo_arrecadacao", codigo: "arrecadacao", peso: 2 }, ...TIPOS_GUIA.map((g) => ({ id: `tipo_${g.id}`, padrao: g.padrao, peso: 1 }))],
  extractSchema: EsquemaDados,

  async extract(ctx: ParsedDocument) {
    const codigos = ctx.codigos.filter(ehArrecadacao);
    const tipo = tipoDaGuia(ctx.ocr.texto);
    // só é guia com código de arrecadação; o nome do tributo sozinho (ex.: carta sobre IPVA) não basta
    if (codigos.length === 0) return { reconhecido: false, tipo: "outro", motivo: "sem código de arrecadação", dados: null, origemCampos: {} };
    const principal = melhorCodigo(codigos)!;
    const linha = ehDecodificado(principal.resultado) ? principal.resultado.linhaDigitavel : principal.digitos;
    const doTexto = codigos.find((c) => c.fonte === "texto" && c.resultado.valido && c !== principal);
    const impressa = principal.fonte === "imagem" && doTexto && ehDecodificado(doTexto.resultado) ? doTexto.resultado.linhaDigitavel : null;
    const texto = ctx.ocr.texto; // leitura local; o texto mascarado esconderia números úteis
    const valor = valorImpresso(texto, ROTULO_VALOR);
    const venc = dataImpressa(texto, ROTULO_VENC);
    const valores: Record<string, string | null> = {
      linha_digitavel: linha,
      linha_impressa: impressa,
      tipo_guia: tipo?.nome ?? null,
      valor_impresso: valor ? String(valor.centavos) : null,
      vencimento_impresso: venc?.iso ?? null,
    };
    const { arrecadacao, resultado } = analisarGuia(valores, ctx.hoje, principal.fonte === "texto" ? "texto" : "confirmada", true);
    const campos: Record<string, CampoDocumento> = {
      linha_digitavel: campo("Código (linha digitável)", "digitos", principal.fonte === "imagem" ? "codigo" : principal.fonte === "usuario" ? "usuario" : "texto", linha, {
        confianca: principal.fonte === "texto" ? 0.85 : 1,
        status: resultado?.valido ? "ok" : "inconsistente",
        motivos: resultado && !resultado.valido ? [descreverErros(resultado.erros)] : [],
        editavel: true,
      }),
      ...(impressa ? { linha_impressa: campo("Código impresso", "digitos", "texto", impressa, { confianca: 0.85, editavel: true }) } : {}),
      tipo_guia: campo("Tipo de guia (pelo texto)", "texto", "texto", valores.tipo_guia),
      ...camposDoCodigo(arrecadacao),
      valor_impresso: campo("Valor impresso", "centavos", "texto", valores.valor_impresso, { trecho_origem: valor?.trecho ?? null }),
      vencimento_impresso: campo("Vencimento impresso", "data", "texto", valores.vencimento_impresso, { trecho_origem: venc?.trecho ?? null }),
    };
    return {
      reconhecido: true,
      tipo: tipo ? `guia_${tipo.id}` : "guia",
      motivo: `código de arrecadação ${principal.fonte === "imagem" ? "lido da imagem" : "lido do texto"}`,
      dados: { tipo: tipo ? `guia_${tipo.id}` : "guia", descricao_tipo: tipo ? `Guia de arrecadação — ${tipo.nome}` : "Guia ou conta com código de arrecadação", campos, tem_pix: ctx.temPix },
      origemCampos: Object.fromEntries(Object.keys(campos).map((k) => [k, "regras" as const])),
    };
  },

  validate(data, ctx) {
    return analisarGuia(Object.fromEntries(Object.entries(data.campos).map(([k, c]) => [k, c.valor])), ctx.hoje, data.campos.linha_digitavel?.fonte === "texto" ? "texto" : "confirmada", true).achados;
  },

  explicarDocumento(_tipo, confirmados, { hoje, base }) {
    const { arrecadacao, resultado, achados } = analisarGuia(confirmados, hoje);
    const linha = soDigitos(confirmados.linha_digitavel) || null;
    const campos: Record<string, CampoDocumento> = {
      linha_digitavel: campo("Código (linha digitável)", "digitos", "usuario", arrecadacao?.linhaDigitavel ?? linha, { confianca: 1, status: !linha ? "ausente" : resultado?.valido ? "ok" : "inconsistente", editavel: false }),
      ...camposDoCodigo(arrecadacao),
    };
    for (const [k, rot, fmt] of [
      ["tipo_guia", "Tipo de guia", "texto"],
      ["valor_impresso", "Valor impresso", "centavos"],
      ["vencimento_impresso", "Vencimento impresso", "data"],
    ] as const) {
      const val = fmt === "data" ? dataOuNull(confirmados[k]) : fmt === "centavos" ? (centavosOuNull(confirmados[k])?.toString() ?? null) : confirmados[k];
      if (val) campos[k] = campo(rot, fmt, "usuario", val, { confianca: 1, editavel: false });
    }
    return { campos, achados, afirmacoes: afirmacoesGuia(arrecadacao, confirmados, achados, base) };
  },

  knowledgeQuery: () => ({ dominio: "pagamentos", tipo_documento: "guia" }),
  explainConstraints: { secoes: ["afirmacoes"], maxPorSecao: 12 },
  renderTemplate: () => [],
  evalFixtures: "eval/guia",
};

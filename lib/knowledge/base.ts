/**
 * Base de conhecimento curada (seção 8). Arquivos em knowledge/<dominio>/*.yaml, validados com Zod
 * na inicialização. Aceita também o formato antigo (convertido na leitura, com teste).
 *
 * Uma entrada só é UTILIZÁVEL (explicação, regra de cálculo, calendário) se:
 *  - status = "verificado_fonte";
 *  - revisao_humana != "reprovada";
 *  - está dentro da vigência (vigencia_fim nula ou >= hoje).
 * Entradas "a_verificar" nunca alimentam explicação: o app orienta a confirmar no órgão emissor.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { hojeBrasil } from "@/lib/calendar/datas";
import { DataISO, TipoDocumento } from "@/lib/schemas";
import type { RegrasFeriados } from "@/lib/calendar/feriados";

const data = z.preprocess((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v), DataISO.nullable());

export const EntradaBase = z
  .object({
    /** único, estável, com namespace: <dominio>.<topico>.<assunto> */
    id: z.string().regex(/^[a-z][a-z0-9_]*(\.[a-z0-9_]+){2,}$/),
    /** id do formato antigo, aceito como alias */
    id_antigo: z.string().nullable().optional(),
    dominio: z.string().regex(/^[a-z][a-z0-9_]*$/),
    topico: z.string().min(1),
    /** legal: norma oficial (.gov.br); tecnica: especificação técnica publicada (FEBRABAN, banco); orientacao: texto do app */
    natureza: z.enum(["legal", "tecnica", "orientacao"]),
    uso: z.array(z.enum(["explicacao", "regra", "calendario"])).min(1),
    titulo: z.string().min(1),
    texto: z.string().min(1),
    condicoes: z.object({
      /** tipos de documento a que a entrada se aplica (autuacao, penalidade, boleto, guia, generico…) */
      tipo_documento: z.array(z.string().regex(/^[a-z_]+$/)).min(1),
      codigos_infracao: z.array(z.string()).default([]),
    }),
    fonte: z.object({
      titulo: z.string().nullable(),
      url: z.string().url().nullable(),
      trecho_referencia: z.string().nullable(),
      /** citação literal da fonte (o que foi conferido) */
      citacao: z.string().nullable(),
    }),
    data_verificacao: data,
    vigencia_inicio: data,
    vigencia_fim: data,
    status: z.enum(["a_verificar", "verificado_fonte"]),
    revisao_humana: z.enum(["pendente", "aprovada", "reprovada"]),
    /** nome e papel de quem revisou (advogado, despachante) */
    revisado_por: z.string().nullable(),
    data_revisao: data,
    dados: z.record(z.string(), z.unknown()).optional(),
    notas: z.string().default(""),
  })
  .strict()
  .superRefine((e, ctx) => {
    if (!e.id.startsWith(`${e.dominio}.`)) ctx.addIssue({ code: "custom", message: `${e.id}: id precisa começar pelo domínio (${e.dominio}.)` });
    if (e.revisao_humana === "aprovada" && (!e.revisado_por || !e.data_revisao)) {
      ctx.addIssue({ code: "custom", message: `${e.id}: revisão aprovada exige revisado_por e data_revisao` });
    }
    if (e.status !== "verificado_fonte") return;
    if (!e.data_verificacao) ctx.addIssue({ code: "custom", message: `${e.id}: verificado_fonte exige data_verificacao` });
    if (e.texto.trim() === "TODO") ctx.addIssue({ code: "custom", message: `${e.id}: verificado_fonte com texto TODO` });
    if (e.natureza === "legal") {
      if (!e.fonte.url || !/^https:\/\/(www\.)?(planalto\.gov\.br|gov\.br|[a-z0-9.-]+\.gov\.br)\//.test(e.fonte.url)) {
        ctx.addIssue({ code: "custom", message: `${e.id}: fonte legal precisa de URL oficial (.gov.br)` });
      }
      if (!e.fonte.citacao) ctx.addIssue({ code: "custom", message: `${e.id}: fonte legal verificada exige fonte.citacao` });
    }
    if (e.natureza === "tecnica" && (!e.fonte.url?.startsWith("https://") || !e.fonte.citacao)) {
      ctx.addIssue({ code: "custom", message: `${e.id}: fonte técnica verificada exige URL https e fonte.citacao` });
    }
  });
export type EntradaBase = z.infer<typeof EntradaBase>;

/* ------------------------------------------------------------------ */
/* Formato antigo (até 2026-11-25): convertido na leitura              */
/* ------------------------------------------------------------------ */

const EntradaLegada = z.object({
  id: z.string(),
  natureza: z.enum(["legal", "orientacao"]),
  uso: z.array(z.enum(["explicacao", "regra", "calendario"])),
  titulo: z.string(),
  referencia: z.string().nullable(),
  texto: z.string(),
  texto_fonte: z.string().nullable(),
  fonte: z.string(),
  data_verificacao: data,
  status: z.enum(["verificado", "a_verificar"]),
  revisao_humana: z.enum(["pendente", "aprovada"]),
  aplica_a: z.object({ tipo_documento: z.array(TipoDocumento), codigos_infracao: z.array(z.string()).default([]) }),
  dados: z.record(z.string(), z.unknown()).optional(),
  todo: z.string().nullable().optional(),
});

/**
 * Converte uma entrada do formato antigo. "verificado" passa a "verificado_fonte" com revisão
 * humana PENDENTE (mesmo que antes estivesse "aprovada": o schema novo exige revisor e data).
 */
export function converterLegada(bruto: unknown, dominio: string): unknown {
  const e = EntradaLegada.parse(bruto);
  const slug = e.id.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return {
    id: `${dominio}.legado.${slug}`,
    id_antigo: e.id,
    dominio,
    topico: "legado",
    natureza: e.natureza,
    uso: e.uso,
    titulo: e.titulo,
    texto: e.texto,
    condicoes: e.aplica_a,
    fonte: { titulo: null, url: /^https:\/\//.test(e.fonte) ? e.fonte : null, trecho_referencia: e.referencia, citacao: e.texto_fonte },
    data_verificacao: e.data_verificacao,
    vigencia_inicio: null,
    vigencia_fim: null,
    status: e.status === "verificado" ? "verificado_fonte" : "a_verificar",
    revisao_humana: "pendente",
    revisado_por: null,
    data_revisao: null,
    ...(e.dados ? { dados: e.dados } : {}),
    notas: e.todo ?? "",
  };
}

const ehLegada = (x: unknown) => typeof x === "object" && x !== null && "aplica_a" in x;

/* ------------------------------------------------------------------ */
/* Carregamento                                                        */
/* ------------------------------------------------------------------ */

export interface Base {
  entradas: EntradaBase[];
  /** por id novo E por id antigo (alias) */
  porId: Map<string, EntradaBase>;
}

export function carregarBaseDeTextos(arquivos: { nome: string; conteudo: string; dominio?: string }[]): Base {
  const entradas: EntradaBase[] = [];
  for (const arq of arquivos) {
    const lista = z.array(z.unknown()).parse(parse(arq.conteudo));
    for (const item of lista) {
      const bruto = ehLegada(item) ? converterLegada(item, arq.dominio ?? "transito") : item;
      const r = EntradaBase.safeParse(bruto);
      if (!r.success) {
        throw new Error(`Base inválida em ${arq.nome}: ${r.error.issues.map((i) => i.message).join("; ")}`);
      }
      entradas.push(r.data);
    }
  }
  const porId = new Map<string, EntradaBase>();
  for (const e of entradas) {
    if (porId.has(e.id)) throw new Error(`id duplicado na base: ${e.id}`);
    porId.set(e.id, e);
  }
  for (const e of entradas) {
    if (!e.id_antigo) continue;
    if (porId.has(e.id_antigo)) throw new Error(`alias em conflito na base: ${e.id_antigo}`);
    porId.set(e.id_antigo, e);
  }
  return { entradas, porId };
}

export function diretorioBase(): string {
  const fora = process.env.ENTENDI_KNOWLEDGE_DIR;
  return fora ? path.resolve(/*turbopackIgnore: true*/ fora) : path.join(process.cwd(), "knowledge");
}

/** Lê knowledge/<dominio>/*.yaml (e *.yaml soltos na raiz, para compatibilidade). */
export function lerArquivosDaBase(dir = diretorioBase()): { nome: string; conteudo: string; dominio: string }[] {
  const saida: { nome: string; conteudo: string; dominio: string }[] = [];
  for (const nome of readdirSync(dir).sort()) {
    const p = path.join(dir, nome);
    if (statSync(p).isDirectory()) {
      for (const f of readdirSync(p).sort()) {
        if (f.endsWith(".yaml")) saida.push({ nome: `${nome}/${f}`, conteudo: readFileSync(path.join(p, f), "utf8"), dominio: nome });
      }
    } else if (nome.endsWith(".yaml")) {
      saida.push({ nome, conteudo: readFileSync(p, "utf8"), dominio: "transito" });
    }
  }
  return saida;
}

let cache: Base | null = null;

export function carregarBase(): Base {
  if (cache) return cache;
  cache = carregarBaseDeTextos(lerArquivosDaBase());
  return cache;
}

/* ------------------------------------------------------------------ */
/* Consulta                                                            */
/* ------------------------------------------------------------------ */

/** Verificada na fonte, não reprovada e dentro da vigência. */
export function utilizavel(e: EntradaBase, hoje: string = hojeBrasil()): boolean {
  if (e.status !== "verificado_fonte") return false;
  if (e.revisao_humana === "reprovada") return false;
  if (e.vigencia_inicio && hoje < e.vigencia_inicio) return false;
  if (e.vigencia_fim && hoje > e.vigencia_fim) return false;
  return true;
}

/** Retorna a entrada (por id novo ou antigo) só se for utilizável. */
export function entradaVerificada(base: Base, id: string): EntradaBase | undefined {
  const e = base.porId.get(id);
  return e && utilizavel(e) ? e : undefined;
}

/** Recupera entradas UTILIZÁVEIS para explicação, por tipo de documento e código de infração. */
export function recuperarParaExplicacao(base: Base, tipo: TipoDocumento | string, codigoInfracao: string | null): EntradaBase[] {
  return base.entradas.filter((e) => {
    if (!utilizavel(e)) return false;
    if (!e.uso.includes("explicacao")) return false;
    if (!e.condicoes.tipo_documento.includes(tipo)) return false;
    const cods = e.condicoes.codigos_infracao;
    if (cods.length === 0) return true;
    return codigoInfracao !== null && cods.includes(normalizarCodigo(codigoInfracao));
  });
}

export function normalizarCodigo(c: string): string {
  return c.replace(/[^0-9]/g, "");
}

/** Regras de feriados montadas SÓ a partir de entradas utilizáveis de uso "calendario". */
export function regrasFeriadosDaBase(base: Base): { regras: RegrasFeriados; base_ids: string[] } {
  const fixos = new Set<string>();
  const ids: string[] = [];
  let sexta = false;
  for (const e of base.entradas) {
    if (!utilizavel(e) || !e.uso.includes("calendario")) continue;
    const f = z.array(z.string().regex(/^\d{2}-\d{2}$/)).safeParse(e.dados?.feriados_fixos);
    if (f.success) {
      f.data.forEach((d) => fixos.add(d));
      ids.push(e.id);
    }
    if (e.dados?.sexta_da_paixao_provavel === true) {
      sexta = true;
      ids.push(e.id);
    }
  }
  return { regras: { fixos: [...fixos].sort(), incluirSextaDaPaixaoComoProvavel: sexta }, base_ids: ids };
}

/** Lê `dados` de uma entrada utilizável com schema. Retorna null se não for utilizável. */
export function dadosVerificados<T>(base: Base, id: string, schema: z.ZodType<T>): T | null {
  const e = entradaVerificada(base, id);
  if (!e) return null;
  const r = schema.safeParse(e.dados);
  return r.success ? r.data : null;
}

/* ------------------------------------------------------------------ */
/* Verificação para CI (seção 8)                                       */
/* ------------------------------------------------------------------ */

export interface ProblemaBase {
  id: string;
  gravidade: "erro" | "aviso";
  mensagem: string;
}

/**
 * Erros (CI falha): entrada legal VERIFICADA sem URL, vigência vencida.
 * Avisos: verificação mais antiga que `diasVencimento`; pendência (a_verificar) ainda sem URL.
 * (id duplicado e schema inválido já falham no carregamento.)
 */
export function verificarBase(base: Base, hoje: string, diasVencimento: number): ProblemaBase[] {
  const problemas: ProblemaBase[] = [];
  const msDia = 86_400_000;
  for (const e of base.entradas) {
    if (e.natureza === "legal" && !e.fonte.url) {
      // verificada sem URL não pode chegar ao usuário (erro); pendência sem URL é lista de trabalho (aviso)
      problemas.push(
        e.status === "verificado_fonte"
          ? { id: e.id, gravidade: "erro", mensagem: "fonte.url ausente em entrada legal verificada" }
          : { id: e.id, gravidade: "aviso", mensagem: "pendência ainda sem fonte oficial (pesquisar)" },
      );
    }
    if (e.vigencia_fim && hoje > e.vigencia_fim) problemas.push({ id: e.id, gravidade: "erro", mensagem: `vigência vencida em ${e.vigencia_fim}` });
    if (e.status === "verificado_fonte" && e.data_verificacao) {
      const dias = Math.floor((Date.parse(hoje) - Date.parse(e.data_verificacao)) / msDia);
      if (dias > diasVencimento) problemas.push({ id: e.id, gravidade: "aviso", mensagem: `verificação com ${dias} dias (limite ${diasVencimento})` });
    }
  }
  return problemas;
}

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { DataISO, TipoDocumento } from "@/lib/schemas";
import type { RegrasFeriados } from "@/lib/calendar/feriados";

export const EntradaBase = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    natureza: z.enum(["legal", "orientacao"]),
    uso: z.array(z.enum(["explicacao", "regra", "calendario"])).min(1),
    titulo: z.string().min(1),
    referencia: z.string().nullable(),
    texto: z.string().min(1),
    texto_fonte: z.string().nullable(),
    fonte: z.string().min(1),
    data_verificacao: z.preprocess(
      (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v),
      DataISO.nullable(),
    ),
    status: z.enum(["verificado", "a_verificar"]),
    revisao_humana: z.enum(["pendente", "aprovada"]),
    aplica_a: z.object({
      tipo_documento: z.array(TipoDocumento).min(1),
      codigos_infracao: z.array(z.string()).default([]),
    }),
    dados: z.record(z.string(), z.unknown()).optional(),
    todo: z.string().nullable().optional(),
  })
  .strict()
  .superRefine((e, ctx) => {
    if (e.status !== "verificado") return;
    if (!e.data_verificacao) ctx.addIssue({ code: "custom", message: `${e.id}: verificado exige data_verificacao` });
    if (e.texto.trim() === "TODO") ctx.addIssue({ code: "custom", message: `${e.id}: verificado com texto TODO` });
    if (e.natureza === "legal") {
      if (!/^https:\/\/(www\.)?(planalto\.gov\.br|gov\.br|[a-z0-9.-]+\.gov\.br)\//.test(e.fonte)) {
        ctx.addIssue({ code: "custom", message: `${e.id}: fonte legal precisa ser URL oficial (.gov.br)` });
      }
      if (!e.texto_fonte) ctx.addIssue({ code: "custom", message: `${e.id}: fonte legal verificada exige texto_fonte` });
    }
  });
export type EntradaBase = z.infer<typeof EntradaBase>;

export interface Base {
  entradas: EntradaBase[];
  porId: Map<string, EntradaBase>;
}

export function carregarBaseDeTextos(arquivos: { nome: string; conteudo: string }[]): Base {
  const entradas: EntradaBase[] = [];
  for (const arq of arquivos) {
    const bruto = parse(arq.conteudo);
    const lista = z.array(z.unknown()).parse(bruto);
    for (const item of lista) {
      const r = EntradaBase.safeParse(item);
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
  return { entradas, porId };
}

let cache: Base | null = null;

export function diretorioBase(): string {
  const fora = process.env.ENTENDI_KNOWLEDGE_DIR;
  return fora ? path.resolve(/*turbopackIgnore: true*/ fora) : path.join(process.cwd(), "knowledge");
}

export function carregarBase(): Base {
  if (cache) return cache;
  const dir = diretorioBase();
  const arquivos = readdirSync(dir)
    .filter((f) => f.endsWith(".yaml"))
    .sort()
    .map((nome) => ({ nome, conteudo: readFileSync(path.join(dir, nome), "utf8") }));
  cache = carregarBaseDeTextos(arquivos);
  return cache;
}

/** Só entradas verificadas podem ser usadas. Retorna undefined se não existir ou não estiver verificada. */
export function entradaVerificada(base: Base, id: string): EntradaBase | undefined {
  const e = base.porId.get(id);
  return e && e.status === "verificado" ? e : undefined;
}

/** Recupera entradas VERIFICADAS para explicação, por tipo de documento e código de infração. */
export function recuperarParaExplicacao(
  base: Base,
  tipo: TipoDocumento,
  codigoInfracao: string | null,
): EntradaBase[] {
  return base.entradas.filter((e) => {
    if (e.status !== "verificado") return false;
    if (!e.uso.includes("explicacao")) return false;
    if (!e.aplica_a.tipo_documento.includes(tipo)) return false;
    const cods = e.aplica_a.codigos_infracao;
    if (cods.length === 0) return true;
    return codigoInfracao !== null && cods.includes(normalizarCodigo(codigoInfracao));
  });
}

export function normalizarCodigo(c: string): string {
  return c.replace(/[^0-9]/g, "");
}

/** Regras de feriados montadas SÓ a partir de entradas verificadas de uso "calendario". */
export function regrasFeriadosDaBase(base: Base): { regras: RegrasFeriados; base_ids: string[] } {
  const fixos = new Set<string>();
  const ids: string[] = [];
  let sexta = false;
  for (const e of base.entradas) {
    if (e.status !== "verificado" || !e.uso.includes("calendario")) continue;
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

/** Lê `dados` de uma entrada verificada com schema. Retorna null se a entrada não estiver verificada. */
export function dadosVerificados<T>(base: Base, id: string, schema: z.ZodType<T>): T | null {
  const e = entradaVerificada(base, id);
  if (!e) return null;
  const r = schema.safeParse(e.dados);
  return r.success ? r.data : null;
}

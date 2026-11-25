import { z } from "zod";
import { ErroLLM } from "@/lib/llm/tipos";
import { montarEntradaExplicar, montarEntradaTexto } from "@/lib/llm/prompts";
import { criarNucleo, type DependenciasNucleo } from "./nucleo";
import type { Categoria, LLMProvider, UsageSnapshot } from "./tipos";

/** Provedor de LLM sobre o núcleo resiliente. Uma instância por requisição (= por documento). */
export function criarProvedor(dep: DependenciasNucleo): LLMProvider {
  const n = criarNucleo(dep);
  const maxChars = dep.cfg.LLM_MAX_INPUT_CHARS;
  return {
    id: dep.transporte.id,
    async classify(input, categorias: Categoria[], opts) {
      if (categorias.length === 0) throw new ErroLLM("configuracao", "classify sem categorias");
      const ids = categorias.map((c) => c.id) as [string, ...string[]];
      const schema = z.object({ tipo: z.enum(ids), motivo: z.string() });
      const r = await n.chamar({
        operacao: opts.operacao,
        schema,
        modelo: n.modeloClassificar,
        sistema: opts.sistema,
        texto: montarEntradaTexto(input, maxChars),
        maxTokens: opts.maxTokens ?? 1024,
        prazoFinal: opts.prazoFinal,
      });
      return r.dados;
    },
    async extract(input, schema, opts) {
      const r = await n.chamar({
        operacao: opts.operacao,
        schema,
        modelo: n.modeloExtrair,
        sistema: opts.sistema,
        texto: montarEntradaTexto(input, maxChars),
        maxTokens: opts.maxTokens ?? 8192,
        prazoFinal: opts.prazoFinal,
      });
      return { dados: r.dados, modelo: r.modelo };
    },
    async explain(input, opts) {
      const r = await n.chamar({
        operacao: opts.operacao,
        schema: input.schema,
        modelo: n.modeloExplicar,
        sistema: opts.sistema,
        texto: montarEntradaExplicar(input),
        maxTokens: opts.maxTokens ?? 8192,
        prazoFinal: opts.prazoFinal,
      });
      return r.dados;
    },
    usage: n.uso,
  };
}

/** LLM_PROVIDER=none: nunca chama rede. Quem usa cai nas regras e templates determinísticos. */
export function provedorNenhum(): LLMProvider {
  const uso: UsageSnapshot = { provedor: "none", chamadas: 0, cache: 0, novasTentativas: 0, tokensEntrada: 0, tokensSaida: 0, porModelo: {}, erros: [] };
  const indisponivel = async (): Promise<never> => {
    throw new ErroLLM("configuracao", "LLM_PROVIDER=none: sem provedor de LLM");
  };
  return { id: "none", classify: indisponivel, extract: indisponivel, explain: indisponivel, usage: () => structuredClone(uso) };
}

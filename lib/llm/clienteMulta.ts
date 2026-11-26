/**
 * Adaptador: o pipeline da multa (interface ClienteLLM) sobre a camada de provedor (LLMProvider).
 * Os prompts e schemas são os mesmos de antes, para não mudar resultados em relação à linha de base.
 * Na etapa de plugins, esta lógica vai para o plugin multa_transito.
 */
import type { LLMProvider } from "@/lib/providers";
import { ClassificarExtrairLLM, ExplicacaoLLM, ExtracaoLLM, ResumoLLM } from "@/lib/schemas";
import { SYSTEM_CLASSIFICAR, SYSTEM_CLASSIFICAR_E_EXTRAIR, SYSTEM_EXPLICAR, SYSTEM_EXTRAIR, SYSTEM_RESUMIR } from "./prompts";
import type { ClienteLLM } from "./tipos";

const CATEGORIAS = [
  { id: "notificacao_autuacao", descricao: "Notificação de Autuação (NA)" },
  { id: "notificacao_penalidade", descricao: "Notificação de Penalidade (NP)" },
  { id: "outro", descricao: "Outro documento" },
  { id: "ilegivel", descricao: "Ilegível" },
] as const;

export function clienteMulta(p: LLMProvider, prazoFinal?: number): ClienteLLM {
  return {
    nome: p.id,
    classificar: async (t) => {
      const r = await p.classify(t, [...CATEGORIAS], { sistema: SYSTEM_CLASSIFICAR, operacao: "classificar", maxTokens: 1024, prazoFinal });
      return { tipo: r.tipo as (typeof CATEGORIAS)[number]["id"], motivo: r.motivo };
    },
    extrair: async (t) =>
      (await p.extract(t, ExtracaoLLM, { sistema: SYSTEM_EXTRAIR, operacao: "extrair", maxTokens: 8192, prazoFinal })).dados,
    classificarEExtrair: async (t) =>
      (await p.extract(t, ClassificarExtrairLLM, { sistema: SYSTEM_CLASSIFICAR_E_EXTRAIR, operacao: "classificar_extrair", maxTokens: 8192, prazoFinal })).dados,
    explicar: (e) =>
      p.explain({ caso: e.caso, trechos: e.trechos, feedback: e.feedback, schema: ExplicacaoLLM }, { sistema: SYSTEM_EXPLICAR, operacao: "explicar", maxTokens: 8192, prazoFinal }),
    // o feedback é gerado pelo NOSSO verificador (texto fixo, sem dados do documento): vai nas instruções
    resumir: async (t, feedback) =>
      (
        await p.extract(t, ResumoLLM, {
          sistema: feedback ? `${SYSTEM_RESUMIR}

A versão anterior teve problemas. Corrija:
${feedback}` : SYSTEM_RESUMIR,
          operacao: feedback ? "resumir_correcao" : "resumir",
          maxTokens: 4096,
          prazoFinal,
        })
      ).dados,
    uso: () => p.usage(),
  };
}

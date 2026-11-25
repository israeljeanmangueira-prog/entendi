/**
 * Contrato da camada de provedor de LLM (seção 5.1 do pedido).
 *
 * Regras:
 * - Toda entrada de texto é `MaskedText`: um tipo que SÓ a redação (lib/pipeline/redact.ts) produz.
 *   Uma regra de ESLint proíbe `as MaskedText` fora dela.
 * - Toda saída é validada com Zod antes de voltar ao pipeline.
 * - Nenhum módulo fora de lib/providers importa SDK de provedor (regra de ESLint).
 */
import type { z } from "zod";
import type { CodigoErroLLM, MotivoFallback } from "@/lib/llm/tipos";

declare const marcaTextoMascarado: unique symbol;
/** Texto que já passou pela redação de PII. Não crie com `as`: use redigir(). */
export type MaskedText = string & { readonly [marcaTextoMascarado]: true };

export type IdProvedor = "gemini" | "anthropic" | "none";
export type Etapa = "classify" | "extract" | "explain";

export interface CallOpts {
  /** Instruções de sistema da tarefa (sem dados do caso). */
  sistema: string;
  /** Instante (epoch ms) em que o orçamento de tempo do documento acaba. */
  prazoFinal?: number;
  /** Nome curto da operação, para cache e contagem de uso (ex.: "classificar", "extrair"). */
  operacao: string;
  /** Teto de tokens de saída. */
  maxTokens?: number;
}

export interface Categoria {
  id: string;
  descricao: string;
}

export interface ClassifyResult {
  tipo: string;
  motivo: string;
}

export interface ExtractResult<T> {
  dados: T;
  modelo: string;
}

export interface ExplainInput<T> {
  /** Dados do caso já mascarados e resultados calculados em código. */
  caso: Record<string, MaskedText | null>;
  /** Trechos da base curada (conteúdo público, sem PII). */
  trechos: { id: string; titulo: string; texto: string }[];
  /** Na nova tentativa, os problemas apontados pelo verificador. */
  feedback?: string;
  schema: z.ZodType<T>;
}

export interface UsoPorModelo {
  chamadas: number;
  tokensEntrada: number;
  tokensSaida: number;
}

/** Uso de UMA instância (uma requisição = um documento). */
export interface UsageSnapshot {
  provedor: IdProvedor;
  chamadas: number;
  cache: number;
  novasTentativas: number;
  tokensEntrada: number;
  tokensSaida: number;
  porModelo: Record<string, UsoPorModelo>;
  erros: CodigoErroLLM[];
}

export interface LLMProvider {
  id: IdProvedor;
  classify(input: MaskedText, categorias: Categoria[], opts: CallOpts): Promise<ClassifyResult>;
  extract<T>(input: MaskedText, schema: z.ZodType<T>, opts: CallOpts): Promise<ExtractResult<T>>;
  explain<T>(input: ExplainInput<T>, opts: CallOpts): Promise<T>;
  usage(): UsageSnapshot;
}

export type { MotivoFallback };

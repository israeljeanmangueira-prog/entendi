/**
 * Contrato de plugin por tipo de documento (seção 9 do pedido).
 * Cada plugin declara seu nível de risco, os sinais determinísticos que o reconhecem, como extrair
 * (regras primeiro; LLM só se falhar), validar, calcular prazos, consultar a base e explicar.
 */
import type { z } from "zod";
import type { Base } from "@/lib/knowledge/base";
import type { ClienteLLM, MotivoFallback } from "@/lib/llm/tipos";
import type { CodigoEncontrado } from "@/lib/pipeline/barcode";
import type { ResultadoOCR } from "@/lib/pipeline/ocr";
import type { ResultadoRedacao } from "@/lib/pipeline/redact";
import type { AfirmacaoDocumento, Alerta } from "@/lib/schemas";

/**
 * VERDE: dados verificáveis por código. AMARELO: regras com base curada. VERMELHO: interpretação
 * contábil/fiscal (só descrever e checar aritmética). CINZA: tipo desconhecido (resumo com trechos).
 */
export type RiskLevel = "verde" | "amarelo" | "vermelho" | "cinza";

export const DESCRICAO_RISCO: Record<RiskLevel, string> = {
  verde: "Dados que o Entendi confere por cálculo (por exemplo, dígitos verificadores).",
  amarelo: "Explicação baseada em regras com fonte oficial. Confira com o órgão emissor se tiver dúvida.",
  vermelho: "Documento técnico: o Entendi só descreve os números e confere contas, sem concluir se está certo.",
  cinza: "Baixa confiabilidade: confira com o órgão emissor ou com um profissional.",
};

/** Campo extraído, com a origem e o trecho (já mascarado) que o sustenta. Nunca logar `evidence`. */
export interface Field<T> {
  value: T | null;
  /** 1 quando vem de cálculo/código; < 1 quando vem de OCR ou LLM */
  confidence: number;
  source: "barcode" | "xml" | "regex" | "llm" | "user";
  evidence?: string;
}

/** Inconsistência VERIFICÁVEL, apresentada como fato ("o dígito verificador não confere"). */
export interface Finding {
  code: string;
  severity: "info" | "atencao" | "alerta";
  message: string;
  fieldRefs: string[];
  /** entradas da base que sustentam a mensagem, quando houver */
  base_ids?: string[];
}

/**
 * Sinal determinístico de reconhecimento: padrão sobre o texto mascarado e normalizado (sem acento,
 * minúsculo) e/ou presença de um código (boleto ou arrecadação) com tamanho certo, lido antes da redação.
 */
export interface SignalRule {
  id: string;
  padrao?: RegExp;
  codigo?: "boleto" | "arrecadacao";
  peso: number;
}

/** Documento já lido e mascarado: o que o plugin recebe. */
export interface ParsedDocument {
  red: ResultadoRedacao;
  ocr: ResultadoOCR;
  hoje: string;
  base: Base;
  prazoFinal?: number;
  /** classificar e extrair numa chamada só, quando o LLM for usado para as duas coisas */
  combinado: boolean;
  /** códigos de barras/linhas digitáveis encontrados (imagem, texto ou digitados), já validados */
  codigos: CodigoEncontrado[];
  /** há QR Code no padrão Pix na imagem (só a presença) */
  temPix: boolean;
}

/** Serviços que o pipeline entrega ao plugin. Nenhum plugin importa SDK de provedor. */
export interface ServicosPlugin {
  /** cliente de LLM com fallback determinístico (texto mascarado apenas) */
  llm: ClienteLLM;
  /** há provedor de LLM utilizável neste documento (redação segura e LLM_PROVIDER != none) */
  temProvedor: boolean;
}

export interface ResultadoExtracao<TExtract> {
  /** o plugin reconheceu o documento como seu */
  reconhecido: boolean;
  /** subtipo (ex.: notificacao_autuacao) e o motivo da classificação */
  tipo: string;
  motivo: string;
  dados: TExtract | null;
  origemCampos: Record<string, "regras" | "llm">;
}

export interface KnowledgeQuery {
  dominio: string;
  tipo_documento: string;
  codigo?: string | null;
}

export interface ExplainConstraints {
  /** seções da explicação, na ordem */
  secoes: string[];
  /** máximo de afirmações por seção */
  maxPorSecao: number;
}

export interface DocumentPlugin<TExtract, TConfirmado> {
  id: string;
  name: string;
  risk: RiskLevel;
  version: string;
  classifySignals: SignalRule[];
  extractSchema: z.ZodType<TExtract>;
  /** regras primeiro; LLM só para o que as regras não resolvem */
  extract(ctx: ParsedDocument, s: ServicosPlugin): Promise<ResultadoExtracao<TExtract>>;
  /** quando nenhum sinal casou: o plugin pode tentar reconhecer com o LLM (ex.: carta sem rótulos) */
  extractWithoutSignals?(ctx: ParsedDocument, s: ServicosPlugin): Promise<ResultadoExtracao<TExtract>>;
  validate(data: TExtract, ctx: ParsedDocument): Finding[];
  deadlines?(data: TConfirmado, kb: Base, hoje: string): unknown[];
  knowledgeQuery(data: TConfirmado): KnowledgeQuery;
  explainConstraints: ExplainConstraints;
  /** explicação determinística (sem LLM), a partir da base */
  renderTemplate(data: TConfirmado, kb: Base): { secao: string; texto: string; base_ids: string[] }[];
  /** pasta com os casos sintéticos de avaliação deste plugin */
  evalFixtures: string;
  /**
   * Plugins de documento: achados e explicação a partir dos campos CONFIRMADOS (recalcula o que vem do
   * código). Determinístico nos VERDES. Formato da seção 11: afirmacoes[{ texto, tipo, ref }].
   */
  explicarDocumento?(
    tipo: string,
    confirmados: Record<string, string | null>,
    info: { hoje: string; base: Base },
  ): { campos: Record<string, import("@/lib/schemas").CampoDocumento>; achados: Finding[]; afirmacoes: AfirmacaoDocumento[] };
}

export interface AnaliseDoPlugin {
  plugin: string;
  risco: RiskLevel;
  /** para a tela atual da multa */
  alertas: Alerta[];
  fallback: MotivoFallback | null;
}

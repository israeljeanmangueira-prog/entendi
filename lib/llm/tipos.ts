import type { ClassificacaoLLM, ClassificarExtrairLLM, ExplicacaoLLM, ExtracaoLLM } from "@/lib/schemas";

export interface TrechoParaExplicar {
  id: string;
  titulo: string;
  texto: string;
}

export interface EntradaExplicar {
  /** Dados do caso SEM PII (já confirmados pelo usuário) e resultados calculados em código. */
  caso: Record<string, string | null>;
  trechos: TrechoParaExplicar[];
  /** Na segunda tentativa, os problemas encontrados pelo verificador. */
  feedback?: string;
}

/** De onde veio a resposta: do Gemini ou do substituto determinístico (regex/templates). */
export type OrigemLLM = "gemini" | "heuristico";

/** Por que o substituto determinístico foi usado. */
export type MotivoFallback = "cota_esgotada" | "indisponivel" | "configuracao" | "saida_invalida";

/**
 * Tudo que o pipeline pede a um modelo de linguagem. Recebe SEMPRE texto já mascarado.
 * Nenhuma imagem é enviada.
 */
export interface ClienteLLM {
  nome: string;
  classificar(textoMascarado: string): Promise<ClassificacaoLLM>;
  extrair(textoMascarado: string): Promise<ExtracaoLLM>;
  /** Uma chamada só para classificar e extrair (economiza cota). */
  classificarEExtrair(textoMascarado: string): Promise<ClassificarExtrairLLM>;
  explicar(entrada: EntradaExplicar): Promise<ExplicacaoLLM>;
  /** Se alguma resposta desta requisição veio do substituto determinístico, e por quê. */
  fallback?(): MotivoFallback | null;
}

export type CodigoErroLLM =
  | "recusa"
  | "saida_invalida"
  | "configuracao"
  | "api"
  /** cota diária acabou (local ou informada pela API). Não adianta repetir hoje. */
  | "cota_esgotada"
  /** limite por minuto: esperar mais do que o permitido nesta requisição */
  | "limite_taxa"
  /** 5xx/timeout depois das novas tentativas, ou circuito aberto */
  | "indisponivel";

export class ErroLLM extends Error {
  constructor(
    public codigo: CodigoErroLLM,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

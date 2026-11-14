import type { ClassificacaoLLM, ExplicacaoLLM, ExtracaoLLM } from "@/lib/schemas";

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

/**
 * Tudo que o pipeline pede a um modelo de linguagem. Recebe SEMPRE texto já mascarado.
 * (A imagem só é enviada no modo opcional "imagem tarjada".)
 */
export interface ClienteLLM {
  nome: string;
  classificar(textoMascarado: string): Promise<ClassificacaoLLM>;
  extrair(textoMascarado: string, imagemTarjadaPng?: Uint8Array): Promise<ExtracaoLLM>;
  explicar(entrada: EntradaExplicar): Promise<ExplicacaoLLM>;
}

export class ErroLLM extends Error {
  constructor(
    public codigo: "recusa" | "saida_invalida" | "configuracao" | "api",
    mensagem: string,
  ) {
    super(mensagem);
  }
}

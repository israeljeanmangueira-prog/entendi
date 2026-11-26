import { z } from "zod";

/** Data no formato ISO (AAAA-MM-DD), sem fuso. */
export const DataISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "data deve ser AAAA-MM-DD");
export type DataISO = z.infer<typeof DataISO>;

export const TipoDocumento = z.enum(["autuacao", "penalidade"]);
export type TipoDocumento = z.infer<typeof TipoDocumento>;

/* ------------------------------------------------------------------ */
/* Saídas do LLM (formas "soltas": o código normaliza e valida depois) */
/* ------------------------------------------------------------------ */

export const ClassificacaoLLM = z.object({
  tipo: z.enum(["notificacao_autuacao", "notificacao_penalidade", "outro", "ilegivel"]),
  motivo: z.string(),
});
export type ClassificacaoLLM = z.infer<typeof ClassificacaoLLM>;

/** Cada campo extraído vem como TEXTO como aparece no documento. Datas e valores são convertidos em código. */
const CampoTextoLLM = z.object({
  valor: z.string().nullable(),
  confianca: z.number(),
  trecho_origem: z.string().nullable(),
});

export const ExtracaoLLM = z.object({
  orgao_autuador: CampoTextoLLM,
  data_infracao: CampoTextoLLM,
  data_emissao: CampoTextoLLM,
  codigo_infracao: CampoTextoLLM,
  descricao: CampoTextoLLM,
  valor: CampoTextoLLM,
  local: CampoTextoLLM,
  prazo_defesa: CampoTextoLLM,
  tipo_documento: z.object({
    valor: z.enum(["autuacao", "penalidade"]).nullable(),
    confianca: z.number(),
    trecho_origem: z.string().nullable(),
  }),
});
export type ExtracaoLLM = z.infer<typeof ExtracaoLLM>;

/** Resumo do plugin genérico (CINZA): cada frase com o trecho LITERAL do documento que a sustenta. */
export const ResumoLLM = z.object({
  afirmacoes: z.array(z.object({ texto: z.string(), trecho: z.string() })).max(10),
});
export type ResumoLLM = z.infer<typeof ResumoLLM>;

/** Classificação e extração numa chamada só. `campos` é null para "outro" e "ilegivel". */
export const ClassificarExtrairLLM = ClassificacaoLLM.extend({ campos: ExtracaoLLM.nullable() });
export type ClassificarExtrairLLM = z.infer<typeof ClassificarExtrairLLM>;
export const NOMES_CAMPOS = [
  "orgao_autuador",
  "data_infracao",
  "data_emissao",
  "codigo_infracao",
  "descricao",
  "valor",
  "local",
  "prazo_defesa",
  "tipo_documento",
] as const;
export type NomeCampo = (typeof NOMES_CAMPOS)[number];

export const AfirmacaoLLM = z.object({
  texto: z.string(),
  base_ids: z.array(z.string()),
});
export type AfirmacaoLLM = z.infer<typeof AfirmacaoLLM>;

export const ExplicacaoLLM = z.object({
  o_que_e: z.array(AfirmacaoLLM),
  opcoes: z.array(AfirmacaoLLM),
  quando_buscar_ajuda: z.array(AfirmacaoLLM),
});
export type ExplicacaoLLM = z.infer<typeof ExplicacaoLLM>;

/* ------------------------------------------------------------------ */
/* Campos normalizados (depois do extract + validate)                  */
/* ------------------------------------------------------------------ */

export const StatusCampo = z.enum(["ok", "baixa_confianca", "inconsistente", "ausente"]);
export type StatusCampo = z.infer<typeof StatusCampo>;

export const CampoNormalizado = z.object({
  /** Valor normalizado como texto (datas em ISO, valor em centavos como string). */
  valor: z.string().nullable(),
  /** Texto original como o LLM leu (para o usuário comparar). */
  original: z.string().nullable(),
  confianca: z.number().min(0).max(1),
  trecho_origem: z.string().nullable(),
  status: StatusCampo,
  motivos: z.array(z.string()),
});
export type CampoNormalizado = z.infer<typeof CampoNormalizado>;

export type CamposNormalizados = Record<NomeCampo, CampoNormalizado>;

/** Alerta gerado pelas regras determinísticas (não bloqueia, só informa). */
export const Alerta = z.object({
  codigo: z.string(),
  mensagem: z.string(),
  base_ids: z.array(z.string()),
});
export type Alerta = z.infer<typeof Alerta>;

/* ------------------------------------------------------------------ */
/* Dados confirmados pelo usuário (entrada de /api/explicar)           */
/* ------------------------------------------------------------------ */

export const CamposConfirmados = z
  .object({
    orgao_autuador: z.string().trim().max(200).nullable(),
    data_infracao: DataISO.nullable(),
    data_emissao: DataISO.nullable(),
    codigo_infracao: z.string().trim().max(20).nullable(),
    descricao: z.string().trim().max(500).nullable(),
    valor_centavos: z.number().int().min(0).max(100_000_00).nullable(),
    local: z.string().trim().max(300).nullable(),
    prazo_defesa: DataISO.nullable(),
    tipo_documento: TipoDocumento,
  })
  .strict();
export type CamposConfirmados = z.infer<typeof CamposConfirmados>;

/* ------------------------------------------------------------------ */
/* Prazos e explicação final                                           */
/* ------------------------------------------------------------------ */

export const Prazo = z.object({
  nome: z.string(),
  data_limite: DataISO.nullable(),
  dias_corridos_restantes: z.number().int().nullable(),
  dias_uteis_restantes: z.number().int().nullable(),
  dia_semana: z.string().nullable(),
  avisos: z.array(z.string()),
  formula: z.string(),
  origem: z.enum(["documento", "regra_base"]),
  base_ids: z.array(z.string()),
});
export type Prazo = z.infer<typeof Prazo>;

export const ValorCalculado = z.object({
  nome: z.string(),
  valor_centavos: z.number().int(),
  formula: z.string(),
  base_ids: z.array(z.string()),
});
export type ValorCalculado = z.infer<typeof ValorCalculado>;

export const Afirmacao = z.object({
  texto: z.string().min(1),
  base_ids: z.array(z.string()).min(1),
});
export type Afirmacao = z.infer<typeof Afirmacao>;

export const Explicacao = z.object({
  o_que_e: z.array(Afirmacao),
  opcoes: z.array(Afirmacao),
  quando_buscar_ajuda: z.array(Afirmacao),
});
export type Explicacao = z.infer<typeof Explicacao>;

export const FonteUsada = z.object({
  id: z.string(),
  titulo: z.string(),
  referencia: z.string().nullable(),
  /** URL oficial, ou "interna" para orientações do app */
  fonte: z.string(),
  fonte_titulo: z.string().nullable(),
  natureza: z.enum(["legal", "tecnica", "orientacao"]),
  data_verificacao: DataISO.nullable(),
  /** enquanto não for "aprovada", a tela mostra "conteúdo ainda não revisado por profissional" */
  revisao_humana: z.enum(["pendente", "aprovada", "reprovada"]),
});
export type FonteUsada = z.infer<typeof FonteUsada>;


/* ------------------------------------------------------------------ */
/* Plugins de documento (boleto, guia, genérico): formato da seção 11  */
/* ------------------------------------------------------------------ */

export const CampoDocumento = CampoNormalizado.extend({
  rotulo: z.string(),
  formato: z.enum(["texto", "data", "centavos", "digitos"]),
  /** codigo: calculado do código de barras/linha digitável; texto: lido do documento; usuario: digitado */
  fonte: z.enum(["codigo", "texto", "llm", "usuario"]),
  /** campos do código são recalculados no servidor a partir da linha confirmada; não se editam direto */
  editavel: z.boolean(),
});
export type CampoDocumento = z.infer<typeof CampoDocumento>;

export const AfirmacaoDocumento = z.object({
  texto: z.string().min(1),
  tipo: z.enum(["campo", "calculo", "base", "trecho"]),
  /** campo: nome do campo; calculo: nome do cálculo; base: id da base; trecho: trecho literal do documento */
  ref: z.string().min(1),
});
export type AfirmacaoDocumento = z.infer<typeof AfirmacaoDocumento>;

/** Achado verificável, apresentado como fato. */
export const Achado = z.object({
  codigo: z.string(),
  severidade: z.enum(["info", "atencao", "alerta"]),
  mensagem: z.string(),
  campos: z.array(z.string()),
  base_ids: z.array(z.string()),
});
export type Achado = z.infer<typeof Achado>;

export type NivelRisco = "verde" | "amarelo" | "vermelho" | "cinza";

/** Entrada de /api/explicar para plugins de documento (os campos editáveis, como texto). */
export const ConfirmacaoDocumento = z
  .object({
    plugin: z.string().regex(/^[a-z_]{1,40}$/),
    tipo: z.string().regex(/^[a-z_]{1,40}$/),
    campos: z.record(z.string().regex(/^[a-z_]{1,40}$/), z.string().trim().max(300).nullable()).refine((r) => Object.keys(r).length <= 20, "campos demais"),
  })
  .strict();
export type ConfirmacaoDocumento = z.infer<typeof ConfirmacaoDocumento>;

export interface ResultadoDocumento {
  ok: true;
  fluxo: "documento";
  plugin: string;
  risco: NivelRisco;
  /** explicação curta do nível de risco (selo) */
  selo: string;
  hoje: DataISO;
  tipo: string;
  descricao_tipo: string;
  campos: Record<string, CampoDocumento>;
  achados: Achado[];
  afirmacoes: AfirmacaoDocumento[];
  afirmacoes_omitidas: number;
  fontes: FonteUsada[];
  revisao_pendente: boolean;
  tem_pix: boolean;
  aviso_llm: string | null;
}

/* ------------------------------------------------------------------ */
/* Respostas da API                                                    */
/* ------------------------------------------------------------------ */

export type RespostaAnalisar =
  | {
      ok: true;
      fluxo: "multa";
      campos: CamposNormalizados;
      alertas: Alerta[];
      tipo: "notificacao_autuacao" | "notificacao_penalidade";
      /** plugin que tratou o documento e seu nível de risco (seção 6) */
      plugin: string;
      risco: "verde" | "amarelo" | "vermelho" | "cinza";
      /** Aviso para a tela quando o modo de regras (sem Gemini) foi usado. */
      aviso_llm: string | null;
    }
  | {
      ok: true;
      fluxo: "documento";
      plugin: string;
      risco: NivelRisco;
      selo: string;
      tipo: string;
      descricao_tipo: string;
      campos: Record<string, CampoDocumento>;
      achados: Achado[];
      tem_pix: boolean;
      aviso_llm: string | null;
      /** genérico (CINZA): não há confirmação; o resultado já vem pronto */
      resultado?: ResultadoDocumento;
    }
  | {
      ok: false;
      motivo: "nao_suportado" | "ilegivel" | "arquivo_invalido" | "erro_interno" | "declaracao_obrigatoria" | "limite_requisicoes" | "origem_invalida" | "linha_invalida";
      mensagem: string;
    };

/** Valor do campo "declaracao" que o servidor exige no modo de teste (LLM_ENV=test). */
export const DECLARACAO_TESTE = "sintetico_ou_autorizado";

export type RespostaExplicar =
  | ResultadoDocumento
  | {
      ok: true;
      fluxo?: "multa";
      hoje: DataISO;
      campos: CamposConfirmados;
      prazos: Prazo[];
      valores: ValorCalculado[];
      alertas: Alerta[];
      explicacao: Explicacao;
      afirmacoes_omitidas: number;
      fontes: FonteUsada[];
      sem_cobertura: boolean;
      /** alguma fonte usada ainda não teve revisão humana (advogado/despachante) */
      revisao_pendente: boolean;
      /** Aviso para a tela quando o modo de regras (sem Gemini) foi usado. */
      aviso_llm: string | null;
    }
  | { ok: false; motivo: "entrada_invalida" | "erro_interno" | "limite_requisicoes" | "origem_invalida"; mensagem: string };

/** Resposta da explicação da multa (fluxo antigo, com seções e base_ids). */
export type RespostaExplicarMulta = Exclude<RespostaExplicar, ResultadoDocumento>;

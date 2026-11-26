/**
 * Logger com lista de PERMITIDOS. Nunca aceita texto livre vindo do documento.
 * Só registra: etapa, evento, duração, contagens numéricas e códigos de erro fixos.
 * (LGPD: o conteúdo do documento não pode aparecer em log.)
 */
type Etapa =
  | "ingest"
  | "barcode"
  | "ocr"
  | "redact"
  | "classify"
  | "extract"
  | "validate"
  | "deadlines"
  | "explain"
  | "verify"
  | "llm"
  | "api";

type CampoPermitido = number | boolean | undefined;

const CODIGOS_PERMITIDOS = /^[a-z0-9_]{1,60}$/;

export function logEvento(
  etapa: Etapa,
  evento: string,
  metricas: Record<string, CampoPermitido> = {},
): void {
  if (!CODIGOS_PERMITIDOS.test(evento)) evento = "evento_invalido";
  const limpo: Record<string, number | boolean> = {};
  for (const [k, v] of Object.entries(metricas)) {
    if (!CODIGOS_PERMITIDOS.test(k)) continue;
    if (typeof v === "number" || typeof v === "boolean") limpo[k] = v;
  }
  if (process.env.NODE_ENV === "test" || process.env.ENTENDI_SILENT_LOG === "1") return;
  console.info(JSON.stringify({ t: new Date().toISOString(), etapa, evento, ...limpo }));
}

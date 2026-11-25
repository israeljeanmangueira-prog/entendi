/** ingest: valida tipo (pelos bytes, não pela extensão) e tamanho. Nada é gravado em disco. */
import { config } from "@/lib/config";


export type TipoArquivo = "jpeg" | "png" | "pdf";

export type ResultadoIngest =
  | { ok: true; tipo: TipoArquivo; bytes: Uint8Array }
  | { ok: false; erro: "vazio" | "muito_grande" | "tipo_nao_suportado"; mensagem: string };

export function detectarTipo(b: Uint8Array): TipoArquivo | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return "pdf";
  return null;
}

export function ingerir(bytes: Uint8Array): ResultadoIngest {
  if (bytes.length === 0) return { ok: false, erro: "vazio", mensagem: "O arquivo está vazio." };
  const max = config().MAX_UPLOAD_MB;
  if (bytes.length > max * 1024 * 1024) {
    return { ok: false, erro: "muito_grande", mensagem: `O arquivo passa de ${max} MB. Tente uma foto menor.` };
  }
  const tipo = detectarTipo(bytes);
  if (!tipo) {
    return {
      ok: false,
      erro: "tipo_nao_suportado",
      mensagem: "Este tipo de arquivo não é aceito. Envie uma foto (JPG ou PNG) ou um PDF.",
    };
  }
  return { ok: true, tipo, bytes };
}

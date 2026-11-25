/**
 * Roda uma vez quando o servidor Next.js inicia, antes de atender requisições.
 * Valida a configuração e aplica a guarda de ambiente: se algo estiver errado,
 * o servidor NÃO inicia (falha cedo, com mensagem clara e sem valores de segredo).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { validarNaPartida } = await import("./lib/config");
    validarNaPartida();
  }
}

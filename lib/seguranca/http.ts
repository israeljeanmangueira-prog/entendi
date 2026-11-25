/**
 * Proteções HTTP das rotas de API (seção 13): rate limit por IP, checagem de origem (sem CORS para
 * outros sites) e leitura do corpo com teto (vale também sem Content-Length / envio chunked).
 * Tudo em memória; nada do conteúdo é registrado.
 */

/** IP do cliente. Atrás de um proxy reverso confiável, o primeiro x-forwarded-for; senão "local". */
export function ipDoCliente(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim().slice(0, 64);
  return req.headers.get("x-real-ip")?.trim().slice(0, 64) || "local";
}

/** Janela deslizante de 60 s por (rota, IP). */
export class LimitePorIp {
  private janelas = new Map<string, number[]>();
  constructor(
    private porMinuto: number,
    private agora: () => number = Date.now,
    private maxChaves = 10_000,
  ) {}

  /** null = liberado; número = segundos até poder tentar de novo. */
  verificar(chave: string): number | null {
    const t = this.agora();
    const lista = (this.janelas.get(chave) ?? []).filter((x) => t - x < 60_000);
    if (lista.length >= this.porMinuto) {
      this.janelas.set(chave, lista);
      return Math.max(1, Math.ceil((60_000 - (t - lista[0])) / 1000));
    }
    lista.push(t);
    this.janelas.delete(chave);
    this.janelas.set(chave, lista);
    // limita a memória: descarta as chaves mais antigas
    while (this.janelas.size > this.maxChaves) this.janelas.delete(this.janelas.keys().next().value as string);
    return null;
  }
}

/**
 * Só aceita POST do próprio site: se o navegador mandou Origin, o host tem de ser o mesmo da
 * requisição. Sem Origin (ferramentas de linha de comando, testes), passa.
 */
export function origemPermitida(req: Request): boolean {
  const origem = req.headers.get("origin");
  if (!origem) return true;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origem).host === host;
  } catch {
    return false;
  }
}

/**
 * Lê o corpo inteiro, mas desiste assim que passar de `maxBytes` (não confia no Content-Length).
 * Retorna null se passou do teto.
 */
export async function lerCorpoLimitado(req: Request, maxBytes: number): Promise<Uint8Array | null> {
  const declarado = Number(req.headers.get("content-length") ?? "NaN");
  if (Number.isFinite(declarado) && declarado > maxBytes) return null;
  if (!req.body) return new Uint8Array();
  const leitor = req.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await leitor.cancel().catch(() => undefined);
      return null;
    }
    partes.push(value);
  }
  const tudo = new Uint8Array(total);
  let i = 0;
  for (const p of partes) {
    tudo.set(p, i);
    i += p.byteLength;
  }
  return tudo;
}

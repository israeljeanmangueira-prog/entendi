import { createHash } from "node:crypto";

/**
 * Cache SÓ em memória (nada vai para disco), com validade e tamanho máximo.
 * A chave é o hash do texto JÁ mascarado: o texto em si não fica guardado como chave.
 * Os valores são saídas validadas do Gemini, que só contêm texto mascarado.
 */
export class CacheMemoria<T> {
  private itens = new Map<string, { valor: T; expira: number }>();

  constructor(
    private maxItens: number,
    private ttlMs: number,
    private agora: () => number = Date.now,
  ) {}

  static chave(...partes: string[]): string {
    const h = createHash("sha256");
    for (const p of partes) h.update(p).update("\u0000");
    return h.digest("hex");
  }

  obter(chave: string): T | undefined {
    const it = this.itens.get(chave);
    if (!it) return undefined;
    if (it.expira <= this.agora()) {
      this.itens.delete(chave);
      return undefined;
    }
    // reinsere para manter a ordem de uso recente (LRU)
    this.itens.delete(chave);
    this.itens.set(chave, it);
    return structuredClone(it.valor);
  }

  guardar(chave: string, valor: T): void {
    this.itens.delete(chave);
    this.itens.set(chave, { valor: structuredClone(valor), expira: this.agora() + this.ttlMs });
    while (this.itens.size > this.maxItens) {
      const maisAntiga = this.itens.keys().next().value as string;
      this.itens.delete(maisAntiga);
    }
  }

  get tamanho(): number {
    return this.itens.size;
  }
}

/**
 * Peças de resiliência para o plano gratuito do Gemini, independentes do SDK:
 * limitador de taxa, novas tentativas com backoff exponencial + jitter, timeout e circuit breaker.
 * Relógio, espera e aleatoriedade são injetáveis para os testes não dependerem do tempo real.
 */
import { ErroLLM } from "./tipos";

export interface Relogio {
  agora(): number;
  dormir(ms: number): Promise<void>;
  aleatorio(): number;
}

export const relogioReal: Relogio = {
  agora: () => Date.now(),
  dormir: (ms) => new Promise((r) => setTimeout(r, ms)),
  aleatorio: () => Math.random(),
};

/** Dia de referência da cota: o Google zera o RPD à meia-noite do horário do Pacífico. */
export function diaDaCota(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(ms));
}

/* ------------------------------------------------------------------ */
/* Limitador de taxa (janela deslizante de 60 s + teto diário)          */
/* ------------------------------------------------------------------ */

export class LimitadorTaxa {
  private janela: number[] = [];
  private dia = "";
  private usadosHoje = 0;
  /** Marcado quando a API responde "cota diária esgotada", mesmo antes do teto local. */
  private esgotadoNoDia: string | null = null;
  private fila: Promise<void> = Promise.resolve();

  constructor(
    private rpm: number,
    private rpd: number,
    private relogio: Relogio = relogioReal,
  ) {}

  /**
   * Espera uma vaga. Lança `cota_esgotada` se o teto diário acabou e `limite_taxa`
   * se a espera passaria de `esperaMaximaMs` (a requisição web não pode ficar presa).
   * As chamadas são atendidas em ordem.
   */
  aguardarVez(esperaMaximaMs: number): Promise<void> {
    const vez = this.fila.then(() => this.reservar(esperaMaximaMs));
    this.fila = vez.catch(() => undefined);
    return vez;
  }

  private async reservar(esperaMaximaMs: number): Promise<void> {
    const inicio = this.relogio.agora();
    for (;;) {
      const agora = this.relogio.agora();
      this.virarDia(agora);
      if (this.esgotadoNoDia === this.dia || this.usadosHoje >= this.rpd) {
        throw new ErroLLM("cota_esgotada", "cota diária do Gemini esgotada");
      }
      this.janela = this.janela.filter((t) => agora - t < 60_000);
      if (this.janela.length < this.rpm) {
        this.janela.push(agora);
        this.usadosHoje++;
        return;
      }
      const espera = 60_000 - (agora - this.janela[0]) + 5;
      if (agora + espera - inicio > esperaMaximaMs) {
        throw new ErroLLM("limite_taxa", "limite por minuto atingido");
      }
      await this.relogio.dormir(espera);
    }
  }

  marcarCotaEsgotada(): void {
    this.virarDia(this.relogio.agora());
    this.esgotadoNoDia = this.dia;
  }

  estado() {
    this.virarDia(this.relogio.agora());
    const agora = this.relogio.agora();
    return {
      usadosNoMinuto: this.janela.filter((t) => agora - t < 60_000).length,
      usadosHoje: this.usadosHoje,
      rpm: this.rpm,
      rpd: this.rpd,
      cotaEsgotada: this.esgotadoNoDia === this.dia || this.usadosHoje >= this.rpd,
    };
  }

  private virarDia(agora: number) {
    const d = diaDaCota(agora);
    if (d !== this.dia) {
      this.dia = d;
      this.usadosHoje = 0;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Classificação dos erros da API                                     */
/* ------------------------------------------------------------------ */

export type TipoFalha =
  /** 429 por minuto, 408, 5xx, timeout, rede: vale repetir */
  | "transitoria"
  /** 429 de cota diária: não repetir hoje */
  | "cota_diaria"
  /** 400, 401, 402, 403, 404: repetir não resolve */
  | "permanente";

export interface FalhaClassificada {
  tipo: TipoFalha;
  status: number | null;
  /** Atraso pedido pela API (RetryInfo / Retry-After), em ms. */
  retryAfterMs: number | null;
}

/**
 * Interpreta um erro do SDK (ApiError tem `status` e `message` com o corpo JSON).
 * A cota diária é reconhecida pelo id da cota ("...PerDay...") ou pelo código `quota_exceeded`.
 * ATENÇÃO: esse reconhecimento depende do texto da API; se o Google mudar o formato,
 * o pior caso é tratar cota diária como limite por minuto (algumas tentativas a mais e fallback).
 */
export function classificarFalha(e: unknown): FalhaClassificada {
  if (e instanceof ErroTimeout) return { tipo: "transitoria", status: null, retryAfterMs: null };
  const status = typeof (e as { status?: unknown })?.status === "number" ? (e as { status: number }).status : null;
  const msg = e instanceof Error ? e.message : String(e ?? "");
  const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(msg);
  const retryAfterMs = m ? Math.round(Number(m[1]) * 1000) : null;
  if (status === 429) {
    const diaria = /PerDay|quota_exceeded|daily quota/i.test(msg);
    return { tipo: diaria ? "cota_diaria" : "transitoria", status, retryAfterMs };
  }
  if (status === null || status === 408 || status >= 500) return { tipo: "transitoria", status, retryAfterMs };
  return { tipo: "permanente", status, retryAfterMs };
}

/* ------------------------------------------------------------------ */
/* Backoff, timeout e circuit breaker                                  */
/* ------------------------------------------------------------------ */

/** Backoff exponencial com "equal jitter": metade fixa, metade aleatória. */
export function atrasoBackoff(tentativa: number, rel: Relogio, baseMs = 1000, maxMs = 30_000): number {
  const teto = Math.min(maxMs, baseMs * 2 ** tentativa);
  return Math.round(teto / 2 + rel.aleatorio() * (teto / 2));
}

export class ErroTimeout extends Error {
  constructor() {
    super("tempo esgotado");
  }
}

/** Executa `fn` com um AbortSignal e desiste depois de `ms` (mesmo que o SDK ignore o sinal). */
export async function comTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, rej) => {
    timer = setTimeout(() => {
      ctrl.abort();
      rej(new ErroTimeout());
    }, ms);
  });
  try {
    return await Promise.race([fn(ctrl.signal), limite]);
  } finally {
    clearTimeout(timer);
  }
}

export class CircuitBreaker {
  private falhas = 0;
  private abertoAte = 0;
  private testando = false;

  constructor(
    private limiarFalhas: number,
    private abertoPorMs: number,
    private relogio: Relogio = relogioReal,
  ) {}

  get estado(): "fechado" | "aberto" | "meio_aberto" {
    if (this.falhas < this.limiarFalhas) return "fechado";
    return this.relogio.agora() < this.abertoAte ? "aberto" : "meio_aberto";
  }

  /** Lança `indisponivel` se o circuito está aberto. No meio-aberto, deixa passar UMA chamada de teste. */
  permitir(): void {
    const e = this.estado;
    if (e === "aberto") throw new ErroLLM("indisponivel", "circuito aberto");
    if (e === "meio_aberto") {
      if (this.testando) throw new ErroLLM("indisponivel", "circuito em teste");
      this.testando = true;
    }
  }

  sucesso(): void {
    this.falhas = 0;
    this.testando = false;
  }

  falha(): void {
    this.testando = false;
    this.falhas++;
    if (this.falhas >= this.limiarFalhas) this.abertoAte = this.relogio.agora() + this.abertoPorMs;
  }
}

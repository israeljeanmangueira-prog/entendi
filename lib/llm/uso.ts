import { logEvento } from "@/lib/log";

/**
 * Contador de uso do Gemini, SÓ em memória (zera quando o servidor reinicia).
 * Serve para o desenvolvedor ver o consumo e ser avisado no log perto do limite.
 * Não guarda nada do documento: só contagens por operação.
 */
export type EventoUso = "chamada" | "cache" | "erro" | "nova_tentativa" | "cota_esgotada" | "fallback";

export class ContadorUso {
  private contagem = new Map<string, number>();
  private ultimoAlerta = { minuto: 0, dia: 0 };

  constructor(private percentualAlerta = 0.8) {}

  registrar(op: string, ev: EventoUso): void {
    const k = `${op}.${ev}`;
    this.contagem.set(k, (this.contagem.get(k) ?? 0) + 1);
  }

  /** Loga um aviso (no máximo um por patamar) quando o uso passa de 80% do RPM ou do RPD. */
  alertarSePerto(e: { usadosNoMinuto: number; usadosHoje: number; rpm: number; rpd: number }): void {
    const pctDia = e.usadosHoje / e.rpd;
    if (pctDia >= this.percentualAlerta && e.usadosHoje !== this.ultimoAlerta.dia) {
      this.ultimoAlerta.dia = e.usadosHoje;
      logEvento("llm", "uso_diario_perto_do_limite", { usados: e.usadosHoje, limite: e.rpd });
    }
    const pctMin = e.usadosNoMinuto / e.rpm;
    if (pctMin >= this.percentualAlerta && e.usadosNoMinuto !== this.ultimoAlerta.minuto) {
      this.ultimoAlerta.minuto = e.usadosNoMinuto;
      logEvento("llm", "uso_por_minuto_perto_do_limite", { usados: e.usadosNoMinuto, limite: e.rpm });
    }
  }

  total(ev: EventoUso): number {
    let n = 0;
    for (const [k, v] of this.contagem) if (k.endsWith(`.${ev}`)) n += v;
    return n;
  }

  resumo(): Record<string, number> {
    return Object.fromEntries([...this.contagem].sort(([a], [b]) => a.localeCompare(b)));
  }

  zerar(): void {
    this.contagem.clear();
  }
}

export const contadorGlobal = new ContadorUso();

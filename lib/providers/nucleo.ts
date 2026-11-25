/**
 * Núcleo de chamada, igual para todos os provedores (seção 5.4):
 * limitador de taxa e circuit breaker POR MODELO, cache em memória por hash do texto mascarado,
 * novas tentativas com backoff exponencial + jitter e TETO de latência, timeout por chamada,
 * orçamento de tempo por documento (prazoFinal), orçamento diário, validação Zod da saída e
 * contagem de chamadas e tokens por instância (= por documento).
 *
 * O transporte (o que fala com o SDK) é a única parte específica de cada provedor.
 */
import { z } from "zod";
import type { Config } from "@/lib/config";
import { CacheMemoria } from "@/lib/llm/cache";
import { PROMPTS_VERSAO } from "@/lib/llm/prompts";
import { CircuitBreaker, LimitadorTaxa, atrasoBackoff, comTimeout, relogioReal, type FalhaClassificada, type Relogio } from "@/lib/llm/resiliencia";
import { ErroLLM, type CodigoErroLLM } from "@/lib/llm/tipos";
import { contadorGlobal, type ContadorUso } from "@/lib/llm/uso";
import { logEvento } from "@/lib/log";
import type { IdProvedor, UsageSnapshot } from "./tipos";

export interface RequisicaoTransporte {
  operacao: string;
  modelo: string;
  sistema: string;
  /** Entrada já montada pelo provedor a partir de MaskedText (rótulos fixos + texto mascarado). */
  texto: string;
  schema: z.ZodType;
  maxTokens: number;
  signal: AbortSignal;
}

export interface RespostaTransporte {
  /** Saída já em objeto (JSON interpretado), ainda NÃO validada. */
  saida: unknown;
  parada: "ok" | "max_tokens" | "recusa";
  tokensEntrada: number;
  tokensSaida: number;
}

export interface Transporte {
  id: Exclude<IdProvedor, "none">;
  chamar(r: RequisicaoTransporte): Promise<RespostaTransporte>;
  /** Interpreta um erro do SDK: transitório (repetir), cota diária ou permanente. */
  classificarFalha(e: unknown): FalhaClassificada;
}

/** Controles que valem para o PROCESSO todo (todas as requisições). */
export interface Compartilhado {
  limitadores: Map<string, LimitadorTaxa>;
  circuitos: Map<string, CircuitBreaker>;
  cache: CacheMemoria<unknown>;
}

export function novoCompartilhado(cfg: Config, relogio: Relogio = relogioReal): Compartilhado {
  return {
    limitadores: new Map(),
    circuitos: new Map(),
    cache: new CacheMemoria<unknown>(cfg.LLM_CACHE_ITEMS, cfg.LLM_CACHE_TTL_MS, () => relogio.agora()),
  };
}

export interface DependenciasNucleo {
  cfg: Config;
  transporte: Transporte;
  compartilhado: Compartilhado;
  relogio?: Relogio;
  usoGlobal?: ContadorUso;
}

/** JSON Schema para a API, gerado do Zod (fonte única do formato). */
export function jsonSchemaDe(schema: z.ZodType): Record<string, unknown> {
  const s = z.toJSONSchema(schema) as Record<string, unknown>;
  delete s.$schema;
  return s;
}

export function criarNucleo(dep: DependenciasNucleo) {
  const { cfg, transporte, compartilhado } = dep;
  const rel = dep.relogio ?? relogioReal;
  const usoGlobal = dep.usoGlobal ?? contadorGlobal;
  const modeloExtrair = cfg.LLM_MODEL_EXTRACT;
  const modeloExplicar = cfg.LLM_MODEL_EXPLAIN ?? cfg.LLM_MODEL_EXTRACT;

  const uso: UsageSnapshot = {
    provedor: transporte.id,
    chamadas: 0,
    cache: 0,
    novasTentativas: 0,
    tokensEntrada: 0,
    tokensSaida: 0,
    porModelo: {},
    erros: [],
  };

  function controles(modelo: string) {
    let lim = compartilhado.limitadores.get(modelo);
    if (!lim) {
      // o modelo de explicação tem limites próprios quando é diferente do de extração
      const soExplicar = modelo === modeloExplicar && modelo !== modeloExtrair;
      const rpm = soExplicar ? (cfg.LLM_RATE_LIMIT_RPM_EXPLAIN ?? cfg.LLM_RATE_LIMIT_RPM) : cfg.LLM_RATE_LIMIT_RPM;
      const rpd = soExplicar ? (cfg.LLM_DAILY_BUDGET_EXPLAIN ?? cfg.LLM_DAILY_BUDGET) : cfg.LLM_DAILY_BUDGET;
      lim = new LimitadorTaxa(rpm, rpd, rel);
      compartilhado.limitadores.set(modelo, lim);
    }
    let circ = compartilhado.circuitos.get(modelo);
    if (!circ) {
      circ = new CircuitBreaker(cfg.LLM_CIRCUIT_FAILURES, cfg.LLM_CIRCUIT_OPEN_MS, rel);
      compartilhado.circuitos.set(modelo, circ);
    }
    return { limitador: lim, circuito: circ };
  }

  const falhar = (codigo: CodigoErroLLM, msg: string): never => {
    uso.erros.push(codigo);
    throw new ErroLLM(codigo, msg);
  };

  /** Tempo que resta no orçamento do documento (Infinity se não houver prazo). */
  const restante = (prazoFinal?: number) => (prazoFinal === undefined ? Infinity : prazoFinal - rel.agora());

  async function chamar<T>(p: {
    operacao: string;
    schema: z.ZodType<T>;
    modelo: string | undefined;
    sistema: string;
    texto: string;
    maxTokens: number;
    prazoFinal?: number;
  }): Promise<{ dados: T; modelo: string }> {
    const modelo = p.modelo;
    if (!modelo) return falhar("configuracao", "modelo não configurado (LLM_MODEL_*)");
    if (transporte.id === "gemini" && !cfg.GEMINI_API_KEY) return falhar("configuracao", "GEMINI_API_KEY não definida");
    if (transporte.id === "anthropic" && !cfg.ANTHROPIC_API_KEY) return falhar("configuracao", "ANTHROPIC_API_KEY não definida");

    const chave = CacheMemoria.chave(PROMPTS_VERSAO, transporte.id, p.operacao, modelo, p.sistema, JSON.stringify(jsonSchemaDe(p.schema)), p.texto);
    const emCache = compartilhado.cache.obter(chave);
    if (emCache !== undefined) {
      uso.cache++;
      usoGlobal.registrar(p.operacao, "cache");
      return { dados: emCache as T, modelo };
    }

    const { limitador, circuito } = controles(modelo);
    let ultimoErro: ErroLLM | null = null;
    for (let tentativa = 0; tentativa < cfg.LLM_MAX_ATTEMPTS; tentativa++) {
      if (restante(p.prazoFinal) <= 0) return falhar("tempo_esgotado", "orçamento de tempo do documento esgotado");
      try {
        circuito.permitir();
        // a espera por vaga nunca passa do orçamento do documento
        await limitador.aguardarVez(Math.min(cfg.LLM_MAX_WAIT_MS, restante(p.prazoFinal)));
      } catch (e) {
        if (!(e instanceof ErroLLM)) throw e;
        // vaga só sairia depois do fim do orçamento do documento: é falta de tempo, não de cota
        const porOrcamento = e.codigo === "limite_taxa" && restante(p.prazoFinal) < cfg.LLM_MAX_WAIT_MS;
        return falhar(porOrcamento ? "tempo_esgotado" : e.codigo, e.message);
      }
      uso.chamadas++;
      usoGlobal.registrar(p.operacao, "chamada");
      usoGlobal.alertarSePerto(limitador.estado());
      const limiteChamada = Math.max(1, Math.min(cfg.LLM_TIMEOUT_MS, restante(p.prazoFinal)));

      let resp: RespostaTransporte;
      try {
        resp = await comTimeout(
          (signal) => transporte.chamar({ operacao: p.operacao, modelo, sistema: p.sistema, texto: p.texto, schema: p.schema, maxTokens: p.maxTokens, signal }),
          limiteChamada,
        );
      } catch (e) {
        const f = transporte.classificarFalha(e);
        logEvento("llm", `falha_${f.tipo}`, { status: f.status ?? 0, tentativa: tentativa + 1 });
        if (f.tipo === "cota_diaria") {
          limitador.marcarCotaEsgotada();
          usoGlobal.registrar(p.operacao, "cota_esgotada");
          circuito.sucesso(); // a API respondeu; o problema é cota, não indisponibilidade
          return falhar("cota_esgotada", "cota diária do provedor esgotada");
        }
        if (f.tipo === "permanente") {
          circuito.sucesso();
          usoGlobal.registrar(p.operacao, "erro");
          return falhar("api", `erro da API (status ${f.status})`);
        }
        circuito.falha();
        usoGlobal.registrar(p.operacao, "erro");
        ultimoErro = new ErroLLM("indisponivel", `falha transitória (status ${f.status ?? "rede/timeout"})`);
        if (tentativa + 1 < cfg.LLM_MAX_ATTEMPTS) {
          const espera = Math.max(f.retryAfterMs ?? 0, atrasoBackoff(tentativa, rel));
          // TETO de latência: se a espera passaria do orçamento, desiste agora (o pipeline usa as regras)
          if (espera >= restante(p.prazoFinal)) return falhar("tempo_esgotado", "nova tentativa passaria do orçamento de tempo");
          uso.novasTentativas++;
          usoGlobal.registrar(p.operacao, "nova_tentativa");
          await rel.dormir(espera);
        }
        continue;
      }
      circuito.sucesso();
      uso.tokensEntrada += resp.tokensEntrada;
      uso.tokensSaida += resp.tokensSaida;
      const pm = (uso.porModelo[modelo] ??= { chamadas: 0, tokensEntrada: 0, tokensSaida: 0 });
      pm.chamadas++;
      pm.tokensEntrada += resp.tokensEntrada;
      pm.tokensSaida += resp.tokensSaida;
      if (resp.parada === "recusa") return falhar("recusa", "o modelo recusou");
      if (resp.parada === "max_tokens") return falhar("saida_invalida", "resposta cortada (max_tokens)");
      const ok = p.schema.safeParse(resp.saida);
      if (!ok.success) return falhar("saida_invalida", "saída fora do schema");
      compartilhado.cache.guardar(chave, ok.data);
      return { dados: ok.data, modelo };
    }
    uso.erros.push(ultimoErro?.codigo ?? "indisponivel");
    throw ultimoErro ?? new ErroLLM("indisponivel", "sem resposta");
  }

  return {
    chamar,
    modeloExtrair,
    modeloExplicar,
    modeloClassificar: cfg.LLM_MODEL_CLASSIFY ?? cfg.LLM_MODEL_EXTRACT,
    uso: (): UsageSnapshot => structuredClone(uso),
  };
}

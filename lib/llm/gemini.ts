/**
 * Cliente Gemini. SÓ roda no servidor (route handlers / scripts).
 *
 * PLANO GRATUITO: o Google pode usar o conteúdo enviado para melhorar seus produtos, e revisores
 * humanos podem lê-lo. Com GEMINI_TIER=free use SOMENTE documentos sintéticos. Mesmo no plano
 * pago, só sai daqui texto JÁ mascarado (nunca imagem, nunca o texto original do OCR).
 *
 * API: `models.generateContent` (sem estado no servidor) com saída JSON via `responseJsonSchema`.
 * O schema é gerado do Zod, e a resposta é revalidada com o MESMO Zod: a API ignora em silêncio
 * restrições como minLength/maxLength, então a validação local continua obrigatória.
 */
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { logEvento } from "@/lib/log";
import { ClassificacaoLLM, ClassificarExtrairLLM, ExplicacaoLLM, ExtracaoLLM } from "@/lib/schemas";
import { CacheMemoria } from "./cache";
import { avisarSePlanoGratuito, lerConfigGemini, type ConfigGemini } from "./config";
import {
  PROMPTS_VERSAO,
  SYSTEM_CLASSIFICAR,
  SYSTEM_CLASSIFICAR_E_EXTRAIR,
  SYSTEM_EXPLICAR,
  SYSTEM_EXTRAIR,
  montarEntradaExplicar,
  montarEntradaTexto,
} from "./prompts";
import {
  CircuitBreaker,
  LimitadorTaxa,
  atrasoBackoff,
  classificarFalha,
  comTimeout,
  relogioReal,
  type Relogio,
} from "./resiliencia";
import { ErroLLM, type ClienteLLM } from "./tipos";
import { ContadorUso, contadorGlobal } from "./uso";

/* ------------------------------------------------------------------ */
/* Transporte (a única parte que fala com o SDK; substituível em teste) */
/* ------------------------------------------------------------------ */

export interface RequisicaoGemini {
  modelo: string;
  sistema: string;
  texto: string;
  jsonSchema: unknown;
  maxTokens: number;
  signal: AbortSignal;
}

export interface RespostaGemini {
  texto: string | undefined;
  finishReason?: string;
  bloqueio?: string;
}

export type Transporte = (r: RequisicaoGemini) => Promise<RespostaGemini>;

export function transporteSdk(apiKey: string): Transporte {
  // repetições automáticas do SDK DESLIGADAS: quem repete é o nosso código (com limitador e circuito)
  let ai: GoogleGenAI | null = null;
  return async (r) => {
    ai ??= new GoogleGenAI({ apiKey, httpOptions: { retryOptions: { attempts: 1 } } });
    const resp = await ai.models.generateContent({
      model: r.modelo,
      contents: r.texto,
      config: {
        systemInstruction: r.sistema,
        temperature: 0.1,
        maxOutputTokens: r.maxTokens,
        responseMimeType: "application/json",
        responseJsonSchema: r.jsonSchema,
        abortSignal: r.signal,
      },
    });
    return {
      texto: resp.text,
      finishReason: resp.candidates?.[0]?.finishReason,
      bloqueio: resp.promptFeedback?.blockReason,
    };
  };
}

/** JSON Schema para a API, gerado do Zod (fonte única do formato). */
export function jsonSchemaDe(schema: z.ZodType): unknown {
  const s = z.toJSONSchema(schema) as Record<string, unknown>;
  delete s.$schema;
  return s;
}

/* ------------------------------------------------------------------ */
/* Núcleo compartilhado (limitador, circuito e cache valem para o processo todo) */
/* ------------------------------------------------------------------ */

export interface DependenciasGemini {
  cfg: ConfigGemini;
  transporte: Transporte;
  relogio?: Relogio;
  limitador?: LimitadorTaxa;
  circuito?: CircuitBreaker;
  cache?: CacheMemoria<unknown>;
  uso?: ContadorUso;
}

type Operacao = "classificar" | "extrair" | "classificar_extrair" | "explicar";

export function criarClienteGemini(dep: DependenciasGemini): ClienteLLM {
  const { cfg, transporte } = dep;
  const rel = dep.relogio ?? relogioReal;
  const cache = dep.cache ?? new CacheMemoria<unknown>(cfg.GEMINI_CACHE_ITENS, cfg.GEMINI_CACHE_TTL_MS, () => rel.agora());
  const uso = dep.uso ?? contadorGlobal;
  const modeloExtrair = cfg.GEMINI_MODEL_EXTRACT;
  const modeloExplicar = cfg.GEMINI_MODEL_EXPLAIN ?? cfg.GEMINI_MODEL_EXTRACT;

  // Limites e sobrecarga são POR MODELO no Gemini: cada modelo tem o seu limitador e o seu circuito.
  const porModelo = new Map<string, { limitador: LimitadorTaxa; circuito: CircuitBreaker }>();
  function controles(modelo: string) {
    let c = porModelo.get(modelo);
    if (!c) {
      const soExplicar = modelo === modeloExplicar && modelo !== modeloExtrair;
      const rpm = soExplicar ? (cfg.GEMINI_RPM_EXPLAIN ?? cfg.GEMINI_RPM) : cfg.GEMINI_RPM;
      const rpd = soExplicar ? (cfg.GEMINI_RPD_EXPLAIN ?? cfg.GEMINI_RPD) : cfg.GEMINI_RPD;
      c = {
        limitador: dep.limitador ?? new LimitadorTaxa(rpm, rpd, rel),
        circuito: dep.circuito ?? new CircuitBreaker(cfg.GEMINI_CIRCUITO_FALHAS, cfg.GEMINI_CIRCUITO_ABERTO_MS, rel),
      };
      porModelo.set(modelo, c);
    }
    return c;
  }

  async function chamar<S extends z.ZodType>(
    op: Operacao,
    schema: S,
    modelo: string | undefined,
    sistema: string,
    texto: string,
    maxTokens: number,
  ): Promise<z.infer<S>> {
    if (!cfg.GEMINI_API_KEY || !modelo) {
      throw new ErroLLM("configuracao", "GEMINI_API_KEY ou GEMINI_MODEL_* não definido");
    }
    const { limitador, circuito } = controles(modelo);
    const chave = CacheMemoria.chave(PROMPTS_VERSAO, op, modelo, sistema, texto);
    const emCache = cache.obter(chave);
    if (emCache !== undefined) {
      uso.registrar(op, "cache");
      return emCache as z.infer<S>;
    }

    let ultimoErro: ErroLLM | null = null;
    for (let tentativa = 0; tentativa < cfg.GEMINI_MAX_TENTATIVAS; tentativa++) {
      circuito.permitir();
      await limitador.aguardarVez(cfg.GEMINI_ESPERA_MAXIMA_MS);
      uso.registrar(op, "chamada");
      uso.alertarSePerto(limitador.estado());
      let resp: RespostaGemini;
      try {
        resp = await comTimeout(
          (signal) => transporte({ modelo, sistema, texto, jsonSchema: jsonSchemaDe(schema), maxTokens, signal }),
          cfg.GEMINI_TIMEOUT_MS,
        );
      } catch (e) {
        const f = classificarFalha(e);
        logEvento("llm", `falha_${f.tipo}`, { status: f.status ?? 0, tentativa: tentativa + 1 });
        if (f.tipo === "cota_diaria") {
          limitador.marcarCotaEsgotada();
          uso.registrar(op, "cota_esgotada");
          circuito.sucesso(); // a API respondeu; o problema é cota, não indisponibilidade
          throw new ErroLLM("cota_esgotada", "cota diária do Gemini esgotada");
        }
        if (f.tipo === "permanente") {
          circuito.sucesso();
          uso.registrar(op, "erro");
          throw new ErroLLM("api", `erro da API (status ${f.status})`);
        }
        circuito.falha();
        uso.registrar(op, "erro");
        ultimoErro = new ErroLLM("indisponivel", `falha transitória (status ${f.status ?? "rede/timeout"})`);
        if (tentativa + 1 < cfg.GEMINI_MAX_TENTATIVAS) {
          uso.registrar(op, "nova_tentativa");
          await rel.dormir(Math.max(f.retryAfterMs ?? 0, atrasoBackoff(tentativa, rel)));
        }
        continue;
      }
      circuito.sucesso();
      if (resp.bloqueio) throw new ErroLLM("recusa", "conteúdo bloqueado pela API");
      if (resp.finishReason === "MAX_TOKENS") throw new ErroLLM("saida_invalida", "resposta cortada (MAX_TOKENS)");
      let json: unknown;
      try {
        json = JSON.parse(resp.texto ?? "");
      } catch {
        throw new ErroLLM("saida_invalida", "resposta não é JSON");
      }
      const ok = schema.safeParse(json);
      if (!ok.success) throw new ErroLLM("saida_invalida", "saída fora do schema");
      cache.guardar(chave, ok.data);
      return ok.data;
    }
    throw ultimoErro ?? new ErroLLM("indisponivel", "sem resposta");
  }

  const entrada = (t: string) => montarEntradaTexto(t, cfg.GEMINI_MAX_CHARS_ENTRADA);

  return {
    nome: `gemini:${modeloExtrair ?? "?"}${modeloExplicar !== modeloExtrair ? `+${modeloExplicar}` : ""}`,
    classificar: (t) => chamar("classificar", ClassificacaoLLM, modeloExtrair, SYSTEM_CLASSIFICAR, entrada(t), 1024),
    extrair: (t) => chamar("extrair", ExtracaoLLM, modeloExtrair, SYSTEM_EXTRAIR, entrada(t), 8192),
    classificarEExtrair: (t) =>
      chamar("classificar_extrair", ClassificarExtrairLLM, modeloExtrair, SYSTEM_CLASSIFICAR_E_EXTRAIR, entrada(t), 8192),
    explicar: (e) => chamar("explicar", ExplicacaoLLM, modeloExplicar, SYSTEM_EXPLICAR, montarEntradaExplicar(e), 8192),
  };
}

/** Cliente do processo: limitadores, circuitos (um por modelo) e cache compartilhados entre as requisições. */
let unico: ClienteLLM | null = null;
export function clienteGeminiDoProcesso(): ClienteLLM {
  if (typeof window !== "undefined") throw new ErroLLM("configuracao", "cliente LLM não pode rodar no navegador");
  if (unico) return unico;
  const cfg = lerConfigGemini();
  avisarSePlanoGratuito(cfg);
  unico = criarClienteGemini({ cfg, transporte: transporteSdk(cfg.GEMINI_API_KEY ?? "") });
  return unico;
}

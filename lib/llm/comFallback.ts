import { logEvento } from "@/lib/log";
import { ErroLLM, type ClienteLLM, type MotivoFallback } from "./tipos";
import { contadorGlobal, type ContadorUso } from "./uso";

/**
 * Tenta o cliente principal (Gemini) e, se ele falhar por QUALQUER motivo (cota, rede, saída inválida,
 * configuração), usa o substituto determinístico (regex/templates). O app nunca quebra por falta de cota.
 *
 * Criado por requisição: `fallback()` diz se esta requisição usou o substituto, para a tela avisar.
 */
export function comFallback(principal: ClienteLLM, reserva: ClienteLLM, uso: ContadorUso = contadorGlobal): ClienteLLM {
  let motivo: MotivoFallback | null = null;

  function motivoDe(e: unknown): MotivoFallback {
    if (!(e instanceof ErroLLM)) return "indisponivel";
    switch (e.codigo) {
      case "cota_esgotada":
        return "cota_esgotada";
      case "configuracao":
        return "configuracao";
      case "tempo_esgotado":
        return "tempo_esgotado";
      case "saida_invalida":
      case "recusa":
        return "saida_invalida";
      default:
        return "indisponivel";
    }
  }

  function envolver<A extends unknown[], R>(op: string, f: (...a: A) => Promise<R>, g: (...a: A) => Promise<R>) {
    return async (...a: A): Promise<R> => {
      try {
        return await f(...a);
      } catch (e) {
        const m = motivoDe(e);
        // a pior causa vence (cota esgotada é a que o usuário precisa saber)
        if (motivo !== "cota_esgotada") motivo = m;
        uso.registrar(op, "fallback");
        logEvento("llm", `fallback_${m}`);
        return g(...a);
      }
    };
  }

  return {
    nome: `${principal.nome}|fallback:${reserva.nome}`,
    classificar: envolver("classificar", principal.classificar, reserva.classificar),
    extrair: envolver("extrair", principal.extrair, reserva.extrair),
    classificarEExtrair: envolver("classificar_extrair", principal.classificarEExtrair, reserva.classificarEExtrair),
    explicar: envolver("explicar", principal.explicar, reserva.explicar),
    resumir: principal.resumir && reserva.resumir ? envolver("resumir", principal.resumir, reserva.resumir) : (reserva.resumir ?? principal.resumir),
    fallback: () => motivo,
    uso: principal.uso,
  };
}

/** Mensagem curta e calma para a tela, sem detalhes técnicos. */
export function avisoDeFallback(m: MotivoFallback | null | undefined): string | null {
  switch (m) {
    case "cota_esgotada":
      return "O limite diário de uso do assistente de linguagem acabou. Usamos um modo mais simples, baseado em regras: confira os campos com mais atenção. O limite volta amanhã.";
    case "privacidade":
      return "Para proteger seus dados, este documento não foi enviado ao assistente de linguagem. Usamos um modo mais simples, baseado em regras: confira os campos com mais atenção.";
    case "tempo_esgotado":
      return "O assistente de linguagem demorou demais para responder. Para não fazer você esperar, usamos um modo mais simples, baseado em regras: confira os campos com mais atenção.";
    case "indisponivel":
      return "O assistente de linguagem não respondeu agora. Usamos um modo mais simples, baseado em regras: confira os campos com mais atenção.";
    case "configuracao":
    case "saida_invalida":
      return "Usamos um modo mais simples, baseado em regras, para ler este documento: confira os campos com mais atenção.";
    default:
      return null;
  }
}

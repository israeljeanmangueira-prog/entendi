/**
 * Transporte Gemini (SDK oficial @google/genai, models.generateContent, sem estado no servidor).
 *
 * PLANO GRATUITO: o Google pode usar o conteúdo enviado para melhorar seus produtos, e revisores
 * humanos podem lê-lo. Com LLM_PROVIDER_TIER=free use SOMENTE documentos sintéticos (LLM_ENV=test).
 * Só sai daqui texto JÁ mascarado (MaskedText): nunca imagem, nunca o texto original do OCR.
 *
 * Saída JSON via responseJsonSchema gerado do Zod; a API ignora em silêncio restrições como
 * minLength/maxLength, então o núcleo revalida com o mesmo Zod.
 */
import { GoogleGenAI } from "@google/genai";
import { classificarFalha } from "@/lib/llm/resiliencia";
import { jsonSchemaDe, type Transporte } from "./nucleo";

export function transporteGemini(apiKey: string): Transporte {
  let ai: GoogleGenAI | null = null;
  return {
    id: "gemini",
    // 429 por minuto x cota diária (pelo id da cota), 5xx, 408 e rede: ver lib/llm/resiliencia.ts
    classificarFalha,
    async chamar(r) {
      // repetições automáticas do SDK DESLIGADAS: quem repete é o núcleo (com limitador, circuito e prazo)
      ai ??= new GoogleGenAI({ apiKey, httpOptions: { retryOptions: { attempts: 1 } } });
      const resp = await ai.models.generateContent({
        model: r.modelo,
        contents: r.texto,
        config: {
          systemInstruction: r.sistema,
          temperature: 0.1,
          maxOutputTokens: r.maxTokens,
          responseMimeType: "application/json",
          responseJsonSchema: jsonSchemaDe(r.schema),
          abortSignal: r.signal,
        },
      });
      const meta = resp.usageMetadata;
      const tokensEntrada = meta?.promptTokenCount ?? 0;
      // tokens de "pensamento" são cobrados como saída
      const tokensSaida = (meta?.candidatesTokenCount ?? 0) + (meta?.thoughtsTokenCount ?? 0);
      if (resp.promptFeedback?.blockReason) return { saida: undefined, parada: "recusa", tokensEntrada, tokensSaida };
      if (resp.candidates?.[0]?.finishReason === "MAX_TOKENS") return { saida: undefined, parada: "max_tokens", tokensEntrada, tokensSaida };
      let saida: unknown;
      try {
        saida = JSON.parse(resp.text ?? "");
      } catch {
        saida = undefined; // o núcleo rejeita como "saída fora do schema"
      }
      return { saida, parada: "ok", tokensEntrada, tokensSaida };
    },
  };
}

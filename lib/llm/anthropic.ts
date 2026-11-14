import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { ClassificacaoLLM, ExplicacaoLLM, ExtracaoLLM } from "@/lib/schemas";
import { SYSTEM_CLASSIFICAR, SYSTEM_EXPLICAR, SYSTEM_EXTRAIR } from "./prompts";
import { ErroLLM, type ClienteLLM, type EntradaExplicar } from "./tipos";

type Effort = "low" | "medium" | "high";

/** Cliente Anthropic. SÓ roda no servidor (route handlers / scripts). */
export function criarClienteAnthropic(): ClienteLLM {
  if (typeof window !== "undefined") throw new ErroLLM("configuracao", "cliente LLM não pode rodar no navegador");
  const modelo = process.env.ANTHROPIC_MODEL;
  if (!modelo) throw new ErroLLM("configuracao", "ANTHROPIC_MODEL não definido");
  const client = new Anthropic({ maxRetries: 2, timeout: 90_000 });

  async function chamar<S extends z.ZodType>(
    schema: S,
    system: string,
    content: Anthropic.ContentBlockParam[],
    effort: Effort,
    maxTokens: number,
  ): Promise<z.infer<S>> {
    let resp;
    try {
      resp = await client.messages.parse({
        model: modelo!,
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content }],
        output_config: { format: zodOutputFormat(schema), effort },
      });
    } catch (e) {
      if (e instanceof Anthropic.APIError) throw new ErroLLM("api", `erro da API (status ${e.status ?? "?"})`);
      throw new ErroLLM("saida_invalida", "falha ao interpretar a resposta");
    }
    if (resp.stop_reason === "refusal") throw new ErroLLM("recusa", "o modelo recusou a solicitação");
    if (resp.stop_reason === "max_tokens") throw new ErroLLM("saida_invalida", "resposta cortada (max_tokens)");
    // revalida com Zod mesmo com structured outputs
    const ok = schema.safeParse(resp.parsed_output);
    if (!ok.success) throw new ErroLLM("saida_invalida", "saída fora do schema");
    return ok.data;
  }

  return {
    nome: `anthropic:${modelo}`,
    classificar: (texto) =>
      chamar(ClassificacaoLLM, SYSTEM_CLASSIFICAR, [{ type: "text", text: `TEXTO DO DOCUMENTO:\n<<<\n${texto}\n>>>` }], "low", 2000),
    extrair: (texto, imagem) => {
      const content: Anthropic.ContentBlockParam[] = [];
      if (imagem) {
        content.push({
          type: "image",
          source: { type: "base64", media_type: "image/png", data: Buffer.from(imagem).toString("base64") },
        });
        content.push({ type: "text", text: "A imagem acima já tem os dados pessoais cobertos por tarjas pretas." });
      }
      content.push({ type: "text", text: `TEXTO DO DOCUMENTO (OCR):\n<<<\n${texto}\n>>>` });
      return chamar(ExtracaoLLM, SYSTEM_EXTRAIR, content, "medium", 6000);
    },
    explicar: (e: EntradaExplicar) => {
      const trechos = e.trechos.map((t) => `[${t.id}] ${t.titulo}: ${t.texto}`).join("\n");
      const caso = Object.entries(e.caso)
        .filter(([, v]) => v !== null)
        .map(([k, v]) => `- ${k}: ${v}`)
        .join("\n");
      let texto = `TRECHOS (única fonte permitida):\n${trechos}\n\nDADOS DO CASO:\n${caso}`;
      if (e.feedback) texto += `\n\nA versão anterior teve problemas. Corrija:\n${e.feedback}`;
      return chamar(ExplicacaoLLM, SYSTEM_EXPLICAR, [{ type: "text", text: texto }], "medium", 6000);
    },
  };
}

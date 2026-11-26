/**
 * (OPCIONAL) Envia os documentos SINTÉTICOS do benchmark a uma IA via API, com os MESMOS dois prompts do protocolo
 * manual, numa conversa nova por documento (sem histórico, sem instrução de sistema: como um usuário comum).
 *
 *   GENERICA_PROVEDOR=gemini|anthropic   (obrigatório)
 *   GENERICA_MODELO=<id do modelo>       (obrigatório; nunca fixo no código)
 *   GEMINI_API_KEY / ANTHROPIC_API_KEY   (a do provedor escolhido)
 *   GENERICA_INTERVALO_MS=13000          (pausa entre chamadas; 13 s ≈ 5/min)
 *   GENERICA_SO=A01,B03                  (opcional: só estes ids)
 *
 *   npx tsx --env-file-if-exists=.env.local benchmark/generica/enviar-api.ts
 *
 * Grava/atualiza benchmark/generica/respostas-api.csv (retomável: pula o que já tem resposta).
 * Só dados sintéticos: este script recusa rodar fora de benchmark/dataset/arquivos.
 *
 * Os SDKs são importados aqui de propósito: a "IA genérica" recebe o documento INTEIRO, como um usuário colaria,
 * fora da camada de privacidade do app (que só existe dentro de lib/providers). Isso é o que está sendo comparado.
 * Sem fallback de modelo: mede exatamente o modelo escolhido; recusas são registradas como tal.
 */
// eslint-disable-next-line no-restricted-imports -- benchmark: IA genérica recebe o documento cru (sintético), fora do app
import Anthropic from "@anthropic-ai/sdk";
// eslint-disable-next-line no-restricted-imports -- idem
import { GoogleGenAI } from "@google/genai";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { carregarPrecos, custoDaChamada } from "@/lib/config/precos";
import { lerCSV, linhaCSV } from "../lib/csv";
import { AMOSTRA_REPETICAO, PROMPTS } from "./preparar";

const ARQ = path.join("benchmark", "dataset", "arquivos");
const SAIDA = path.join("benchmark", "generica", "respostas-api.csv");
const NOTA_HOJE = "\n\n(Para este teste, considere que hoje é 26/11/2026.)";
const MIME: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" };

type Parte = { tipo: "texto"; texto: string } | { tipo: "binario"; mime: string; base64: string; nome: string };

function partesDoDocumento(arquivos: string): Parte[] {
  return arquivos.split(";").map((a) => a.trim()).filter(Boolean).map((nome): Parte => {
    const p = path.join(ARQ, nome);
    if (!path.resolve(p).startsWith(path.resolve(ARQ))) throw new Error("arquivo fora do dataset sintético");
    const ext = nome.split(".").pop()!.toLowerCase();
    if (ext === "xml" || ext === "txt") return { tipo: "texto", texto: `Arquivo ${nome}:\n${readFileSync(p, "utf8")}` };
    return { tipo: "binario", mime: MIME[ext], base64: readFileSync(p).toString("base64"), nome };
  });
}

interface Resultado {
  texto: string;
  tokensEntrada: number;
  tokensSaida: number;
  parada: string;
}

async function chamarGemini(modelo: string, prompt: string, partes: Parte[]): Promise<Resultado> {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY ?? "" });
  const resp = await ai.models.generateContent({
    model: modelo,
    contents: [
      {
        role: "user",
        parts: [...partes.map((p) => (p.tipo === "texto" ? { text: p.texto } : { inlineData: { mimeType: p.mime, data: p.base64 } })), { text: prompt }],
      },
    ],
  });
  const m = resp.usageMetadata;
  return {
    texto: resp.text ?? "",
    tokensEntrada: m?.promptTokenCount ?? 0,
    tokensSaida: (m?.candidatesTokenCount ?? 0) + (m?.thoughtsTokenCount ?? 0),
    parada: resp.promptFeedback?.blockReason ? `bloqueio:${resp.promptFeedback.blockReason}` : String(resp.candidates?.[0]?.finishReason ?? ""),
  };
}

async function chamarAnthropic(modelo: string, prompt: string, partes: Parte[]): Promise<Resultado> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const conteudo: Anthropic.ContentBlockParam[] = partes.map((p): Anthropic.ContentBlockParam => {
    if (p.tipo === "texto") return { type: "text", text: p.texto };
    if (p.mime === "application/pdf") return { type: "document", source: { type: "base64", media_type: "application/pdf", data: p.base64 } };
    return { type: "image", source: { type: "base64", media_type: p.mime as "image/png" | "image/jpeg", data: p.base64 } };
  });
  conteudo.push({ type: "text", text: prompt });
  const r = await client.messages.create({ model: modelo, max_tokens: 16000, messages: [{ role: "user", content: conteudo }] });
  const texto = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
  return { texto, tokensEntrada: r.usage.input_tokens, tokensSaida: r.usage.output_tokens, parada: String(r.stop_reason ?? "") };
}

async function main() {
  const provedor = process.env.GENERICA_PROVEDOR;
  const modelo = process.env.GENERICA_MODELO;
  if ((provedor !== "gemini" && provedor !== "anthropic") || !modelo) {
    console.error("Defina GENERICA_PROVEDOR (gemini|anthropic) e GENERICA_MODELO.");
    process.exit(2);
  }
  const intervalo = Number(process.env.GENERICA_INTERVALO_MS ?? 13000);
  const so = process.env.GENERICA_SO?.split(",").map((s) => s.trim());
  const gab = lerCSV(readFileSync(path.join("benchmark", "gabarito.csv"), "utf8")).filter((g) => !so || so.includes(g.id));
  const precos = carregarPrecos();
  const cab = ["id", "prompt", "execucao", "resposta", "ferramenta", "modelo", "data", "parada", "tokens_entrada", "tokens_saida", "custo_usd", "precos_consultados_em", "ms", "erro"];
  const existentes = existsSync(SAIDA) ? lerCSV(readFileSync(SAIDA, "utf8")) : [];
  const feito = new Set(existentes.filter((r) => r.resposta && !r.erro).map((r) => `${r.id}|${r.prompt}|${r.execucao}`));
  const linhas = existentes.map((r) => linhaCSV(cab.map((k) => r[k] ?? "")));

  for (const g of gab) {
    const partes = partesDoDocumento(g.arquivos);
    for (const p of Object.keys(PROMPTS) as (keyof typeof PROMPTS)[]) {
      for (const exec of AMOSTRA_REPETICAO.includes(g.id) ? [1, 2, 3] : [1]) {
        if (feito.has(`${g.id}|${p}|${exec}`)) continue;
        const prompt = PROMPTS[p] + (g.categoria === "D_prazos" ? NOTA_HOJE : "");
        const t0 = Date.now();
        let r: Resultado | null = null;
        let erro = "";
        try {
          r = provedor === "gemini" ? await chamarGemini(modelo, prompt, partes) : await chamarAnthropic(modelo, prompt, partes);
        } catch (e) {
          erro = e instanceof Error ? `${e.name}: ${e.message.slice(0, 200)}` : "erro";
        }
        const custo = r ? custoDaChamada(precos, modelo, r.tokensEntrada, r.tokensSaida, new Date().toISOString().slice(0, 10)) : null;
        linhas.push(
          linhaCSV([g.id, p, exec, r?.texto ?? "", `API ${provedor}`, modelo, new Date().toISOString(), r?.parada ?? "", r?.tokensEntrada ?? "", r?.tokensSaida ?? "", custo ?? "não estimado", precos.modelos[modelo]?.consultado_em ?? "", Date.now() - t0, erro]),
        );
        writeFileSync(SAIDA, [linhaCSV(cab), ...linhas].join("\n") + "\n");
        console.log(`${g.id} ${p} exec${exec} ${erro ? `ERRO ${erro}` : `${r!.tokensEntrada}/${r!.tokensSaida} tokens`} ${Date.now() - t0}ms`);
        await new Promise((ok) => setTimeout(ok, intervalo));
      }
    }
  }
  console.log(`\n${SAIDA}: ${linhas.length} respostas. Copie as respostas para avaliacao.csv seguindo o PROTOCOLO (avaliação humana).`);
}

void main();

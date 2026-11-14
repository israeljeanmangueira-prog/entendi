import { NextResponse } from "next/server";
import { hojeBrasil } from "@/lib/calendar/datas";
import { obterClienteLLM } from "@/lib/llm";
import { logEvento } from "@/lib/log";
import { analisarDocumento } from "@/lib/pipeline/analisar";
import { TAMANHO_MAXIMO } from "@/lib/pipeline/ingest";
import type { RespostaAnalisar } from "@/lib/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const erro = (status: number, r: RespostaAnalisar) => NextResponse.json(r, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const t0 = Date.now();
  const tamanho = Number(req.headers.get("content-length") ?? "0");
  if (tamanho > TAMANHO_MAXIMO + 64 * 1024) {
    return erro(413, { ok: false, motivo: "arquivo_invalido", mensagem: "O arquivo passa de 10 MB. Tente uma foto menor." });
  }
  try {
    const form = await req.formData();
    const arquivo = form.get("arquivo");
    if (!(arquivo instanceof File)) {
      return erro(400, { ok: false, motivo: "arquivo_invalido", mensagem: "Nenhum arquivo foi enviado." });
    }
    let bytes: Uint8Array | null = new Uint8Array(await arquivo.arrayBuffer());
    const visionMode = process.env.VISION_MODE === "redacted_image" ? "redacted_image" : "off";
    const { resposta } = await analisarDocumento(bytes, obterClienteLLM(), hojeBrasil(), { visionMode });
    bytes = null; // descarta o documento (nada é gravado)
    logEvento("api", "analisar_fim", { ok: resposta.ok, ms: Date.now() - t0 });
    const status = resposta.ok ? 200 : resposta.motivo === "erro_interno" ? 502 : 422;
    return NextResponse.json(resposta, { status, headers: { "Cache-Control": "no-store" } });
  } catch {
    // não registra a mensagem do erro: ela poderia conter trechos do documento
    logEvento("api", "analisar_excecao", { ms: Date.now() - t0 });
    return erro(500, { ok: false, motivo: "erro_interno", mensagem: "Algo deu errado do nosso lado. Tente de novo." });
  }
}

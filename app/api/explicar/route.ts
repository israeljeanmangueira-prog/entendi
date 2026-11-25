import { NextResponse } from "next/server";
import { hojeBrasil } from "@/lib/calendar/datas";
import { config } from "@/lib/config";
import { obterClienteLLM } from "@/lib/llm";
import { logEvento } from "@/lib/log";
import { explicarCaso } from "@/lib/pipeline/explicar";
import { CamposConfirmados, type RespostaExplicar } from "@/lib/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (status: number, r: RespostaExplicar) => NextResponse.json(r, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const t0 = Date.now();
  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return json(400, { ok: false, motivo: "entrada_invalida", mensagem: "Dados inválidos." });
  }
  const p = CamposConfirmados.safeParse(corpo);
  if (!p.success) {
    return json(400, { ok: false, motivo: "entrada_invalida", mensagem: "Alguns dados confirmados estão em formato inválido. Revise e tente de novo." });
  }
  try {
    const { resposta } = await explicarCaso(p.data, obterClienteLLM(t0 + config().DOC_TIME_BUDGET_MS), hojeBrasil());
    logEvento("api", "explicar_fim", { ok: resposta.ok, ms: Date.now() - t0 });
    return json(200, resposta);
  } catch {
    logEvento("api", "explicar_excecao", { ms: Date.now() - t0 });
    return json(500, { ok: false, motivo: "erro_interno", mensagem: "Algo deu errado do nosso lado. Tente de novo." });
  }
}

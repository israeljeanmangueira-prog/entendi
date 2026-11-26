import { NextResponse } from "next/server";
import { hojeBrasil } from "@/lib/calendar/datas";
import { config } from "@/lib/config";
import { obterClienteLLM } from "@/lib/llm";
import { logEvento } from "@/lib/log";
import { explicarCaso } from "@/lib/pipeline/explicar";
import { explicarDocumento } from "@/lib/pipeline/explicarDocumento";
import { CamposConfirmados, ConfirmacaoDocumento, type RespostaExplicar } from "@/lib/schemas";
import { LimitePorIp, ipDoCliente, lerCorpoLimitado, origemPermitida } from "@/lib/seguranca/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Os campos confirmados cabem com folga em 16 KB. */
const MAX_JSON = 16 * 1024;

const json = (status: number, r: RespostaExplicar, extra: Record<string, string> = {}) =>
  NextResponse.json(r, { status, headers: { "Cache-Control": "no-store", ...extra } });

let limite: LimitePorIp | null = null;

export async function POST(req: Request) {
  const t0 = Date.now();
  const cfg = config();
  if (!origemPermitida(req)) {
    logEvento("api", "explicar_origem_recusada");
    return json(403, { ok: false, motivo: "origem_invalida", mensagem: "Envio recusado." });
  }
  limite ??= new LimitePorIp(cfg.RATE_LIMIT_EXPLAIN_RPM);
  const espera = limite.verificar(`explicar:${ipDoCliente(req)}`);
  if (espera !== null) {
    logEvento("api", "explicar_limite_ip");
    return json(429, { ok: false, motivo: "limite_requisicoes", mensagem: "Muitos pedidos em pouco tempo. Espere um minuto e tente de novo." }, { "Retry-After": String(espera) });
  }
  let corpo: unknown;
  try {
    const bruto = await lerCorpoLimitado(req, MAX_JSON);
    if (!bruto) return json(413, { ok: false, motivo: "entrada_invalida", mensagem: "Dados grandes demais." });
    corpo = JSON.parse(new TextDecoder().decode(bruto));
  } catch {
    return json(400, { ok: false, motivo: "entrada_invalida", mensagem: "Dados inválidos." });
  }
  // plugins de documento (boleto, guia): explicação determinística a partir dos campos confirmados
  if (corpo && typeof corpo === "object" && "plugin" in corpo) {
    const d = ConfirmacaoDocumento.safeParse(corpo);
    if (!d.success) return json(400, { ok: false, motivo: "entrada_invalida", mensagem: "Alguns dados confirmados estão em formato inválido. Revise e tente de novo." });
    try {
      const r = explicarDocumento(d.data, hojeBrasil());
      if (!r) return json(400, { ok: false, motivo: "entrada_invalida", mensagem: "Tipo de documento desconhecido." });
      logEvento("api", "explicar_fim", { ok: true, ms: Date.now() - t0 });
      return json(200, r);
    } catch {
      logEvento("api", "explicar_excecao", { ms: Date.now() - t0 });
      return json(500, { ok: false, motivo: "erro_interno", mensagem: "Algo deu errado do nosso lado. Tente de novo." });
    }
  }
  const p = CamposConfirmados.safeParse(corpo);
  if (!p.success) {
    return json(400, { ok: false, motivo: "entrada_invalida", mensagem: "Alguns dados confirmados estão em formato inválido. Revise e tente de novo." });
  }
  try {
    const { resposta } = await explicarCaso(p.data, obterClienteLLM(t0 + cfg.DOC_TIME_BUDGET_MS), hojeBrasil());
    logEvento("api", "explicar_fim", { ok: resposta.ok, ms: Date.now() - t0 });
    return json(200, resposta);
  } catch {
    logEvento("api", "explicar_excecao", { ms: Date.now() - t0 });
    return json(500, { ok: false, motivo: "erro_interno", mensagem: "Algo deu errado do nosso lado. Tente de novo." });
  }
}

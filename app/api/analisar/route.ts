import { NextResponse } from "next/server";
import { hojeBrasil } from "@/lib/calendar/datas";
import { config } from "@/lib/config";
import { obterClienteLLM } from "@/lib/llm";
import { logEvento } from "@/lib/log";
import { analisarDocumento, analisarLinhaDigitavel } from "@/lib/pipeline/analisar";
import { DECLARACAO_TESTE, type RespostaAnalisar } from "@/lib/schemas";
import { LimitePorIp, ipDoCliente, lerCorpoLimitado, origemPermitida } from "@/lib/seguranca/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const resposta = (status: number, r: RespostaAnalisar, extra: Record<string, string> = {}) =>
  NextResponse.json(r, { status, headers: { "Cache-Control": "no-store", ...extra } });

let limite: LimitePorIp | null = null;

export async function POST(req: Request) {
  const t0 = Date.now();
  const cfg = config();
  if (!origemPermitida(req)) {
    logEvento("api", "analisar_origem_recusada");
    return resposta(403, { ok: false, motivo: "origem_invalida", mensagem: "Envio recusado." });
  }
  limite ??= new LimitePorIp(cfg.RATE_LIMIT_ANALYZE_RPM);
  const espera = limite.verificar(`analisar:${ipDoCliente(req)}`);
  if (espera !== null) {
    logEvento("api", "analisar_limite_ip");
    return resposta(
      429,
      { ok: false, motivo: "limite_requisicoes", mensagem: "Muitos envios em pouco tempo. Espere um minuto e tente de novo." },
      { "Retry-After": String(espera) },
    );
  }
  const maxBytes = cfg.MAX_UPLOAD_MB * 1024 * 1024;
  try {
    // corpo com teto REAL (não confia no Content-Length; vale também para envio chunked)
    const corpo = await lerCorpoLimitado(req, maxBytes + 64 * 1024);
    if (!corpo) {
      return resposta(413, { ok: false, motivo: "arquivo_invalido", mensagem: `O arquivo passa de ${cfg.MAX_UPLOAD_MB} MB. Tente uma foto menor.` });
    }
    const form = await new Request(req.url, { method: "POST", headers: req.headers, body: new Blob([corpo as Uint8Array<ArrayBuffer>]) }).formData();
    // Modo de teste: só documentos declarados como fictícios ou autorizados (seção 5.5)
    if (cfg.LLM_ENV === "test" && form.get("declaracao") !== DECLARACAO_TESTE) {
      logEvento("api", "analisar_sem_declaracao");
      return resposta(400, {
        ok: false,
        motivo: "declaracao_obrigatoria",
        mensagem: "Este site está em modo de teste. Marque a caixa confirmando que o documento é fictício ou que você tem autorização para usá-lo.",
      });
    }
    // linha digitável colada/digitada pelo usuário (sem arquivo)
    const linha = form.get("linha");
    if (typeof linha === "string" && !form.get("arquivo")) {
      if (linha.length > 200) return resposta(400, { ok: false, motivo: "linha_invalida", mensagem: "A linha digitada é longa demais." });
      const { resposta: r } = await analisarLinhaDigitavel(linha, obterClienteLLM(t0 + cfg.DOC_TIME_BUDGET_MS), hojeBrasil());
      logEvento("api", "analisar_linha_fim", { ok: r.ok, ms: Date.now() - t0 });
      return resposta(r.ok ? 200 : 422, r);
    }
    const arquivo = form.get("arquivo");
    if (!(arquivo instanceof File)) {
      return resposta(400, { ok: false, motivo: "arquivo_invalido", mensagem: "Nenhum arquivo foi enviado." });
    }
    let bytes: Uint8Array | null = new Uint8Array(await arquivo.arrayBuffer());
    // orçamento de tempo do documento: conta desde a chegada da requisição (OCR + LLM)
    const prazoFinal = t0 + cfg.DOC_TIME_BUDGET_MS;
    const { resposta: r } = await analisarDocumento(bytes, obterClienteLLM(prazoFinal), hojeBrasil(), { prazoFinal });
    bytes = null; // descarta o documento (nada é gravado)
    logEvento("api", "analisar_fim", { ok: r.ok, ms: Date.now() - t0 });
    const status = r.ok ? 200 : r.motivo === "erro_interno" ? 502 : 422;
    return resposta(status, r);
  } catch {
    // não registra a mensagem do erro: ela poderia conter trechos do documento
    logEvento("api", "analisar_excecao", { ms: Date.now() - t0 });
    return resposta(500, { ok: false, motivo: "erro_interno", mensagem: "Algo deu errado do nosso lado. Tente de novo." });
  }
}

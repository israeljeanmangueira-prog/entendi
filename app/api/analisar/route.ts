import { NextResponse } from "next/server";
import { hojeBrasil } from "@/lib/calendar/datas";
import { config } from "@/lib/config";
import { obterClienteLLM } from "@/lib/llm";
import { logEvento } from "@/lib/log";
import { analisarDocumento } from "@/lib/pipeline/analisar";
import { TAMANHO_MAXIMO } from "@/lib/pipeline/ingest";
import { DECLARACAO_TESTE, type RespostaAnalisar } from "@/lib/schemas";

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
    // Modo de teste: só documentos declarados como fictícios ou autorizados (seção 5.5)
    if (config().LLM_ENV === "test" && form.get("declaracao") !== DECLARACAO_TESTE) {
      logEvento("api", "analisar_sem_declaracao");
      return erro(400, {
        ok: false,
        motivo: "declaracao_obrigatoria",
        mensagem: "Este site está em modo de teste. Marque a caixa confirmando que o documento é fictício ou que você tem autorização para usá-lo.",
      });
    }
    const arquivo = form.get("arquivo");
    if (!(arquivo instanceof File)) {
      return erro(400, { ok: false, motivo: "arquivo_invalido", mensagem: "Nenhum arquivo foi enviado." });
    }
    let bytes: Uint8Array | null = new Uint8Array(await arquivo.arrayBuffer());
    // orçamento de tempo do documento: conta desde a chegada da requisição (OCR + LLM)
    const prazoFinal = t0 + config().DOC_TIME_BUDGET_MS;
    const { resposta } = await analisarDocumento(bytes, obterClienteLLM(prazoFinal), hojeBrasil(), { prazoFinal });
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

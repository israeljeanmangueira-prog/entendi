/**
 * Roda o pipeline sobre os casos sintéticos e reporta métricas por campo.
 *   npm run eval        -> --offline: OCR e redação reais + extrator heurístico (sem rede)
 *   npm run eval:live   -> --live: OCR e redação reais + LLM da Anthropic (precisa de ANTHROPIC_API_KEY e ANTHROPIC_MODEL)
 * Saída: eval/resultados/relatorio-<modo>.md e .json
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { carregarBase } from "@/lib/knowledge/base";
import { criarClienteAnthropic } from "@/lib/llm/anthropic";
import { criarClienteHeuristico } from "@/lib/llm/heuristico";
import type { ClienteLLM } from "@/lib/llm/tipos";
import { analisarDocumento } from "@/lib/pipeline/analisar";
import { explicarCaso } from "@/lib/pipeline/explicar";
import { normalizarTexto } from "@/lib/pipeline/extract";
import { vazamentos } from "@/lib/pipeline/redact";
import { NOMES_CAMPOS, type CamposNormalizados, type NomeCampo } from "@/lib/schemas";
import type { CampoGabarito, CasoGabarito } from "./gerador/gerar";

process.env.ENTENDI_SILENT_LOG = "1";

const modo = process.argv.includes("--live") ? "live" : "offline";
const visao = process.argv.includes("--visao") ? "redacted_image" : "off";
const filtro = process.argv.find((a) => a.startsWith("--caso="))?.slice(7);

const DIR = path.join(process.cwd(), "eval");
const gab = JSON.parse(readFileSync(path.join(DIR, "casos", "gabarito.json"), "utf8")) as { hoje: string; casos: CasoGabarito[] };

/* --------------------------- comparação de campos -------------------------- */
function esperadoDe(g: CampoGabarito, nome: NomeCampo): string | null {
  switch (nome) {
    case "valor":
      return g.valor_centavos === null ? null : String(g.valor_centavos);
    case "prazo_defesa":
      return g.prazo_defesa;
    default:
      return (g as unknown as Record<string, string | null>)[nome];
  }
}

const tokens = (s: string) => normalizarTexto(s).split(/[^a-z0-9%]+/).filter((t) => t.length > 1);

function confere(nome: NomeCampo, esperado: string | null, obtido: string | null): boolean {
  if (esperado === null) return obtido === null;
  if (obtido === null) return false;
  switch (nome) {
    case "codigo_infracao":
      return esperado.replace(/\D/g, "") === obtido.replace(/\D/g, "");
    case "orgao_autuador": {
      const e = normalizarTexto(esperado);
      const o = normalizarTexto(obtido);
      return o.includes(e) || (e.includes(o) && o.length >= 3);
    }
    case "descricao":
    case "local": {
      const te = tokens(esperado);
      const to = new Set(tokens(obtido));
      return te.filter((t) => to.has(t)).length / te.length >= 0.8;
    }
    default:
      return esperado === obtido;
  }
}

/* ------------------------------------ run ---------------------------------- */
interface ResultadoCaso {
  id: string;
  descricao: string;
  tipo_esperado: string;
  resultado: string; // ok | nao_suportado | ilegivel | erro_interno | arquivo_invalido
  classificacao: string | null;
  ocr_metodo: string | null;
  ocr_confianca: number | null;
  campos?: Record<string, { esperado: string | null; obtido: string | null; certo: boolean; status: string; confianca: number }>;
  inconsistencias_detectadas?: { campo: string; detectada: boolean }[];
  vazamentos: string[];
  explicacao?: { aceitas: number; omitidas: number; motivos: string[] };
  ms: number;
}

async function main() {
  let llm: ClienteLLM;
  if (modo === "live") {
    if (!process.env.ANTHROPIC_API_KEY || !process.env.ANTHROPIC_MODEL) {
      console.error("Modo --live precisa de ANTHROPIC_API_KEY e ANTHROPIC_MODEL.");
      process.exit(2);
    }
    llm = criarClienteAnthropic();
  } else {
    llm = criarClienteHeuristico();
  }
  const base = carregarBase();
  const resultados: ResultadoCaso[] = [];
  const casos = gab.casos.filter((c) => !filtro || c.id === filtro);

  for (const caso of casos) {
    const t0 = Date.now();
    const bytes = new Uint8Array(readFileSync(path.join(DIR, "casos", caso.arquivo)));
    const { resposta, diag } = await analisarDocumento(bytes, llm, gab.hoje, { base, visionMode: visao });
    const r: ResultadoCaso = {
      id: caso.id,
      descricao: caso.descricao,
      tipo_esperado: caso.tipo_esperado,
      resultado: resposta.ok ? "ok" : resposta.motivo,
      classificacao: diag.classificacao?.tipo ?? null,
      ocr_metodo: diag.ocr?.metodo ?? (diag.erroOCR ? `erro_ocr_${diag.erroOCR}` : null),
      ocr_confianca: diag.ocr ? Math.round(diag.ocr.confianca * 100) / 100 : null,
      vazamentos: diag.textoEnviado ? vazamentos(diag.textoEnviado, caso.pii) : [],
      ms: 0,
    };
    if (resposta.ok && caso.campos) {
      r.campos = {};
      for (const nome of NOMES_CAMPOS) {
        const c = (resposta.campos as CamposNormalizados)[nome];
        const esp = esperadoDe(caso.campos, nome);
        r.campos[nome] = { esperado: esp, obtido: c.valor, certo: confere(nome, esp, c.valor), status: c.status, confianca: c.confianca };
      }
      r.inconsistencias_detectadas = caso.inconsistencias_esperadas.map((campo) => ({
        campo,
        detectada: (resposta.campos as CamposNormalizados)[campo as NomeCampo].status === "inconsistente",
      }));
    }
    // Explicação: roda com os campos do GABARITO (simula o usuário confirmando corretamente)
    if (caso.campos) {
      const { resposta: ex, rejeicoes } = await explicarCaso(caso.campos, llm, gab.hoje, base);
      if (ex.ok) {
        const aceitas = Object.values(ex.explicacao).reduce((a, s) => a + s.length, 0);
        r.explicacao = { aceitas, omitidas: ex.afirmacoes_omitidas, motivos: rejeicoes.map((x) => x.motivo) };
      }
    }
    r.ms = Date.now() - t0;
    resultados.push(r);
    process.stdout.write(`${caso.id.padEnd(40)} ${r.resultado.padEnd(14)} ${r.ms}ms\n`);
  }

  const rel = relatorio(resultados);
  mkdirSync(path.join(DIR, "resultados"), { recursive: true });
  const sufixo = `${modo}${visao === "redacted_image" ? "-visao" : ""}${filtro ? `-${filtro}` : ""}`;
  writeFileSync(path.join(DIR, "resultados", `relatorio-${sufixo}.md`), rel);
  writeFileSync(path.join(DIR, "resultados", `relatorio-${sufixo}.json`), JSON.stringify({ modo, visao, llm: llm.nome, hoje: gab.hoje, resultados }, null, 2));
  console.log("\n" + rel);
  process.exit(0);

  function relatorio(rs: ResultadoCaso[]): string {
    const pct = (a: number, b: number) => (b === 0 ? "—" : `${((100 * a) / b).toFixed(0)}% (${a}/${b})`);
    const suportados = rs.filter((r) => r.tipo_esperado.startsWith("notificacao"));
    const recusaveis = rs.filter((r) => !r.tipo_esperado.startsWith("notificacao"));
    const L: string[] = [];
    L.push(`# Relatório de avaliação — modo ${modo}${visao === "redacted_image" ? " (imagem tarjada)" : ""}`);
    L.push("");
    L.push(`- Extrator/LLM: \`${llm.nome}\``);
    L.push(`- Data de referência ("hoje"): ${gab.hoje}`);
    L.push(`- Casos: ${rs.length} (${suportados.length} notificações, ${recusaveis.length} que devem ser recusadas)`);
    L.push("");
    L.push("## Por campo (notificações suportadas)");
    L.push("");
    L.push("Acurácia conta como erro quando o pipeline recusou o documento. **Erro silencioso** = valor errado com status `ok` (o usuário não foi alertado): é a métrica mais perigosa.");
    L.push("");
    L.push("| Campo | Acurácia | Baixa confiança / atenção | Erro silencioso |");
    L.push("|---|---|---|---|");
    for (const nome of NOMES_CAMPOS) {
      let certos = 0;
      let atencao = 0;
      let silencioso = 0;
      let comCampos = 0;
      for (const r of suportados) {
        const c = r.campos?.[nome];
        if (!c) continue;
        comCampos++;
        if (c.certo) certos++;
        if (c.status !== "ok") atencao++;
        if (!c.certo && c.status === "ok") silencioso++;
      }
      L.push(`| ${nome} | ${pct(certos, suportados.length)} | ${pct(atencao, comCampos)} | ${pct(silencioso, comCampos)} |`);
    }
    L.push("");
    L.push("## Classificação e recusa");
    L.push("");
    const recusaCerta = recusaveis.filter((r) => (r.tipo_esperado === "outro" ? r.resultado === "nao_suportado" : r.resultado === "ilegivel" || r.resultado === "nao_suportado")).length;
    const falsaRecusa = suportados.filter((r) => r.resultado !== "ok").length;
    const tipoCerto = suportados.filter((r) => r.classificacao === r.tipo_esperado).length;
    L.push(`- Recusa correta (outros documentos e ilegíveis): ${pct(recusaCerta, recusaveis.length)}`);
    L.push(`- Recusa indevida de notificação válida: ${pct(falsaRecusa, suportados.length)}`);
    L.push(`- Tipo de notificação correto (autuação × penalidade): ${pct(tipoCerto, suportados.length)}`);
    L.push("");
    L.push("## Datas inconsistentes");
    const inc = rs.flatMap((r) => r.inconsistencias_detectadas ?? []);
    const casosInc = gab.casos.filter((c) => c.inconsistencias_esperadas.length).length;
    L.push("");
    L.push(`- Campos inconsistentes detectados: ${pct(inc.filter((x) => x.detectada).length, gab.casos.filter((c) => !filtro || c.id === filtro).reduce((a, c) => a + c.inconsistencias_esperadas.length, 0))} em ${casosInc} casos`);
    L.push("");
    L.push("## Privacidade (PII no texto enviado ao LLM)");
    L.push("");
    const comVaz = rs.filter((r) => r.vazamentos.length);
    const totalPii = gab.casos.filter((c) => !filtro || c.id === filtro).reduce((a, c) => a + c.pii.length, 0);
    L.push(`- Casos com algum vazamento: ${pct(comVaz.length, rs.length)}`);
    L.push(`- Itens de PII vazados: ${pct(comVaz.reduce((a, r) => a + r.vazamentos.length, 0), totalPii)}`);
    if (comVaz.length) {
      L.push("");
      L.push("| Caso | Vazou (tipo do dado) |");
      L.push("|---|---|");
      for (const r of comVaz) {
        const c = gab.casos.find((x) => x.id === r.id)!;
        const tipos = r.vazamentos.map((v) => ["nome", "cpf", "cnh", "placa", "renavam", "endereço", "cep"][c.pii.indexOf(v)] ?? "dado");
        L.push(`| ${r.id} (${c.descricao}) | ${tipos.join(", ")} |`);
      }
    }
    L.push("");
    L.push("## Explicação (verificador de afirmações)");
    L.push("");
    const ex = rs.filter((r) => r.explicacao);
    const aceitas = ex.reduce((a, r) => a + r.explicacao!.aceitas, 0);
    const omitidas = ex.reduce((a, r) => a + r.explicacao!.omitidas, 0);
    const motivos: Record<string, number> = {};
    ex.forEach((r) => r.explicacao!.motivos.forEach((m) => (motivos[m] = (motivos[m] ?? 0) + 1)));
    L.push(`- Afirmações publicadas: ${aceitas}; omitidas pelo verificador (após 1 nova tentativa): ${omitidas}`);
    L.push(`- Motivos de rejeição: ${Object.keys(motivos).length ? Object.entries(motivos).map(([k, v]) => `${k}=${v}`).join(", ") : "nenhum"}`);
    L.push("");
    L.push("## Casos");
    L.push("");
    L.push("| Caso | Esperado | Resultado | OCR | Campos certos | Campos errados |");
    L.push("|---|---|---|---|---|---|");
    for (const r of rs) {
      const cs = r.campos ? Object.entries(r.campos) : [];
      const certos = cs.filter(([, c]) => c.certo).length;
      const errados = cs.filter(([, c]) => !c.certo).map(([n, c]) => `${n}${c.status === "ok" ? "⚠" : ""}`);
      L.push(`| ${r.id} — ${r.descricao} | ${r.tipo_esperado} | ${r.resultado}${r.classificacao ? ` (${r.classificacao})` : ""} | ${r.ocr_metodo ?? "—"} ${r.ocr_confianca ?? ""} | ${r.campos ? `${certos}/${cs.length}` : "—"} | ${errados.join(", ") || "—"} |`);
    }
    L.push("");
    L.push("⚠ = errado sem alerta (status ok).");
    const tempoMedio = rs.reduce((a, r) => a + r.ms, 0) / Math.max(1, rs.length);
    L.push("");
    L.push(`Tempo médio por caso: ${(tempoMedio / 1000).toFixed(1)} s`);
    return L.join("\n");
  }
}

main().catch((e) => {
  console.error("falha no eval:", e instanceof Error ? e.message : "erro");
  process.exit(1);
});

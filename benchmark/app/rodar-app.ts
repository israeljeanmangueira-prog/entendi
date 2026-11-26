/**
 * Lado do APP no benchmark. Roda o pipeline real do Entendi (sem alterar código) em cada documento das
 * categorias implementadas (A boleto, G guia, D prazos/multa), 3 execuções por documento, e grava
 * benchmark/resultados/app.csv.
 *
 *   npx tsx benchmark/app/rodar-app.ts                 → variante "none" (só regras)
 *   npx tsx --env-file-if-exists=.env.local benchmark/app/rodar-app.ts --provedor
 *                                                      → também com o provedor configurado (só dados sintéticos)
 *
 * Simulação do usuário: na tela de confirmação, o usuário aceita os valores COMO LIDOS (não corrige nada).
 * Conclusão "final" = achados depois dessa confirmação (é o que o app mostra no resultado).
 * Cada execução usa um núcleo de provedor novo (cache vazio), para medir variação real.
 */
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { lerConfig, chaveDoProvedor } from "@/lib/config";
import { carregarPrecos, custoDaChamada } from "@/lib/config/precos";
import { carregarBase } from "@/lib/knowledge/base";
import { clienteMulta } from "@/lib/llm/clienteMulta";
import { comFallback } from "@/lib/llm/comFallback";
import { criarClienteHeuristico } from "@/lib/llm/heuristico";
import type { ClienteLLM } from "@/lib/llm/tipos";
import { analisarDocumento } from "@/lib/pipeline/analisar";
import { explicarCaso } from "@/lib/pipeline/explicar";
import { explicarDocumento } from "@/lib/pipeline/explicarDocumento";
import { provisorios } from "@/lib/plugins/multa_transito";
import { criarProvedor, novoCompartilhado, transporteDe, type LLMProvider } from "@/lib/providers";
import type { CamposNormalizados } from "@/lib/schemas";
import { lerCSV, linhaCSV } from "../lib/csv";

const REPETICOES = 3;
const HOJE = "2026-11-26";
/** códigos de achado que significam "há um problema" (o resto é fato informativo: vencido, sem fator…) */
const CODIGOS_PROBLEMA = new Set(["dv_invalido", "tamanho_incorreto", "valor_divergente", "vencimento_divergente", "banco_divergente", "linha_diferente_do_codigo", "tipo_incompativel", "tipo_errado"]);
/** defeito plantado → códigos do app que o detectam */
export const DETECTA: Record<string, string[]> = {
  dv_adulterado: ["dv_invalido", "tamanho_incorreto"],
  valor_divergente: ["valor_divergente"],
  vencimento_divergente: ["vencimento_divergente"],
  banco_divergente: ["banco_divergente"],
  tipo_incompativel: ["tipo_incompativel"],
  linha_diferente_do_codigo: ["linha_diferente_do_codigo"],
};

async function main() {
  const comProvedor = process.argv.includes("--provedor");
  const commit = execSync("git rev-parse --short HEAD").toString().trim();
  const sujo = execSync("git status --porcelain -- lib app components knowledge").toString().trim() !== "";
  const base = carregarBase();
  const precos = carregarPrecos();
  const gab = lerCSV(readFileSync(path.join("benchmark", "gabarito.csv"), "utf8")).filter((g) => ["A_boleto", "G_guia", "D_prazos"].includes(g.categoria));
  const variantes: ("none" | "provedor")[] = comProvedor ? ["none", "provedor"] : ["none"];
  const cfg = lerConfig();
  if (comProvedor && (cfg.LLM_PROVIDER === "none" || !chaveDoProvedor(cfg))) {
    console.error("--provedor exige LLM_PROVIDER e chave no .env.local");
    process.exit(2);
  }
  const modelo = cfg.LLM_MODEL_EXTRACT ?? "sem-modelo";
  const cab = [
    "id", "categoria", "variante", "modelo", "execucao", "resultado", "plugin", "achados_pre", "achados_final", "problema_final", "tipos_problema_final",
    "detectou_defeito_plantado", "campos_lidos_json", "d_data_prazo", "d_dias_corridos", "d_dias_uteis", "d_sinalizou_fim_de_semana_ou_feriado",
    "d_inconsistencias", "d_afirma_data_prorrogada", "ms", "chamadas_llm", "tokens_entrada", "tokens_saida", "custo_usd", "precos_consultados_em",
    "erros", "commit", "data_execucao",
  ];
  const linhas: string[] = [linhaCSV(cab)];
  const data = new Date().toISOString();

  for (const variante of variantes) {
    for (let exec = 1; exec <= REPETICOES; exec++) {
      // núcleo novo por execução: cache vazio (mede variação real entre execuções)
      let prov: LLMProvider | null = null;
      if (variante === "provedor") {
        const c = { ...cfg, LLM_MAX_WAIT_MS: 10 * 60_000, LLM_MAX_ATTEMPTS: Math.max(cfg.LLM_MAX_ATTEMPTS, 6), LLM_CIRCUIT_FAILURES: 12 };
        prov = criarProvedor({ cfg: c, transporte: transporteDe(c), compartilhado: novoCompartilhado(c) });
      }
      for (const g of gab) {
        const llm: ClienteLLM = prov ? comFallback(clienteMulta(prov), criarClienteHeuristico()) : criarClienteHeuristico();
        const u0 = prov?.usage();
        const t0 = Date.now();
        const erros: string[] = [];
        let r: Record<string, unknown> = {};
        try {
          const { resposta } = await analisarDocumento(new Uint8Array(readFileSync(path.join("benchmark", "dataset", "arquivos", g.arquivos))), llm, HOJE, { base });
          r = { resultado: resposta.ok ? "ok" : resposta.motivo, plugin: resposta.ok ? resposta.plugin : "" };
          if (resposta.ok && resposta.fluxo === "documento") {
            const pre = resposta.achados.map((a) => `${a.codigo}:${a.severidade}`);
            const conf = Object.fromEntries(Object.entries(resposta.campos).filter(([, c]) => c.editavel).map(([k, c]) => [k, c.valor]));
            const ex = explicarDocumento({ plugin: resposta.plugin, tipo: resposta.tipo, campos: conf }, HOJE, base);
            const fin = (ex?.achados ?? []).map((a) => `${a.codigo}:${a.severidade}`);
            const tipos = (ex?.achados ?? []).map((a) => a.codigo).filter((c) => CODIGOS_PROBLEMA.has(c));
            r.achados_pre = pre.join(" ");
            r.achados_final = fin.join(" ");
            r.problema_final = tipos.length ? "sim" : "nao";
            r.tipos_problema_final = [...new Set(tipos)].join(" ");
            r.detectou = g.tipo_defeito ? (DETECTA[g.tipo_defeito] ?? []).some((c) => tipos.includes(c)) : "";
            r.campos = Object.fromEntries(Object.entries(resposta.campos).map(([k, c]) => [k, c.valor]));
          } else if (resposta.ok && resposta.fluxo === "multa") {
            const campos = resposta.campos as CamposNormalizados;
            const inconsist = Object.entries(campos).filter(([, c]) => c.status === "inconsistente").map(([k]) => k);
            const { resposta: ex } = await explicarCaso(provisorios(campos), llm, HOJE, base);
            if (ex.ok) {
              const p = ex.prazos[0];
              const textoAvisos = p?.avisos.join(" ") ?? "";
              r.d_data = p?.data_limite ?? "";
              r.d_corridos = p?.dias_corridos_restantes ?? "";
              r.d_uteis = p?.dias_uteis_restantes ?? "";
              r.d_sinalizou = /cai em (um feriado nacional|um s[aá]bado|um domingo)/i.test(textoAvisos) ? "sim" : "nao";
              // afirma data final prorrogada? = alguma data de prazo diferente da impressa
              r.d_prorroga = ex.prazos.some((x) => x.data_limite && x.data_limite !== campos.prazo_defesa.valor) ? "sim" : "nao";
              const textoExplic = Object.values(ex.explicacao).flat().map((a) => a.texto).join(" ");
              if (/pr[oó]ximo dia [uú]til[^.]*\d{2}\/\d{2}\/\d{4}/i.test(textoExplic)) r.d_prorroga = "sim";
            } else erros.push(`explicar:${ex.motivo}`);
            r.d_inconsist = [...inconsist, ...resposta.alertas.map((a) => a.codigo)].join(" ");
            r.problema_final = inconsist.length ? "sim" : "nao";
            r.campos = Object.fromEntries(Object.entries(campos).map(([k, c]) => [k, c.valor]));
          }
        } catch (e) {
          erros.push(e instanceof Error ? e.name : "erro");
        }
        const ms = Date.now() - t0;
        const u = prov?.usage();
        const ti = u && u0 ? u.tokensEntrada - u0.tokensEntrada : 0;
        const to = u && u0 ? u.tokensSaida - u0.tokensSaida : 0;
        const custo = variante === "provedor" ? custoDaChamada(precos, modelo, ti, to, HOJE) : 0;
        linhas.push(
          linhaCSV([
            g.id, g.categoria, variante, variante === "provedor" ? modelo : "", exec, r.resultado ?? "", r.plugin ?? "", r.achados_pre ?? "", r.achados_final ?? "",
            r.problema_final ?? "", r.tipos_problema_final ?? "", r.detectou ?? "", JSON.stringify(r.campos ?? {}), r.d_data ?? "", r.d_corridos ?? "", r.d_uteis ?? "",
            r.d_sinalizou ?? "", r.d_inconsist ?? "", r.d_prorroga ?? "", ms, u && u0 ? u.chamadas - u0.chamadas : 0, ti, to, custo ?? "",
            variante === "provedor" ? (precos.modelos[modelo]?.consultado_em ?? "") : "", erros.join(" "), `${commit}${sujo ? "+alteracoes" : ""}`, data,
          ]),
        );
        console.log(`${variante} exec${exec} ${g.id} ${String(r.resultado ?? "").padEnd(10)} problema=${r.problema_final ?? "-"} ${ms}ms`);
      }
    }
  }
  mkdirSync(path.join("benchmark", "resultados"), { recursive: true });
  writeFileSync(path.join("benchmark", "resultados", "app.csv"), linhas.join("\n") + "\n");
  console.log(`\nbenchmark/resultados/app.csv: ${linhas.length - 1} linhas (commit ${commit}${sujo ? ", com alterações locais no app!" : ""})`);
  process.exit(0);
}

void main();

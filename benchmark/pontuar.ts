/**
 * Pontuação do benchmark: cruza app.csv e avaliacao.csv (IA genérica) com o gabarito e gera docs/relatorio_benchmark.md,
 * aplicando os limiares de benchmark/criterios.md (fixados antes de qualquer resultado).
 * Uso: npx tsx benchmark/pontuar.ts
 */
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { lerCSV } from "./lib/csv";

type Linha = Record<string, string>;
const ler = (p: string): Linha[] => (existsSync(p) ? lerCSV(readFileSync(p, "utf8")) : []);
const gab = ler(path.join("benchmark", "gabarito.csv"));
const app = ler(path.join("benchmark", "resultados", "app.csv"));
const aval = ler(path.join("benchmark", "generica", "avaliacao.csv")).filter((a) => a.apontou_problema || a.e_classificacao || a.d_dias_corridos_afirmados);
const resp = ler(path.join("benchmark", "generica", "respostas.csv"));
const respApi = ler(path.join("benchmark", "generica", "respostas-api.csv"));
const G = new Map(gab.map((g) => [g.id, g]));
const extras = (id: string) => JSON.parse(G.get(id)?.extras_json || "{}");

/* ------------------------------- estatística ------------------------------- */
interface Prop {
  k: number;
  n: number;
}
function wilson({ k, n }: Prop): [number, number] {
  if (!n) return [0, 0];
  const z = 1.96;
  const p = k / n;
  const den = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / den;
  const m = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return [Math.max(0, c - m), Math.min(1, c + m)];
}
const pct = (x: Prop | null) => {
  if (!x || !x.n) return "não medido";
  const [a, b] = wilson(x);
  const k = Number.isInteger(x.k) ? x.k : x.k.toFixed(1);
  return `${Math.round((x.k / x.n) * 100)}% (${k}/${x.n}; IC95% ${Math.round(a * 100)}–${Math.round(b * 100)}%)`;
};
const taxa = (x: Prop | null) => (x && x.n ? x.k / x.n : null);
function quantil(xs: number[], q: number) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
}

/* --------------------------- mapeamento de defeitos ------------------------ */
const CAMPOS_DO_DEFEITO: Record<string, { cheio: string[]; parcial: string[] }> = {
  dv_adulterado: { cheio: ["linha_digitavel"], parcial: ["linha_x_codigo"] },
  valor_divergente: { cheio: ["valor"], parcial: ["total"] },
  vencimento_divergente: { cheio: ["vencimento"], parcial: ["data"] },
  banco_divergente: { cheio: ["banco"], parcial: [] },
  tipo_incompativel: { cheio: ["segmento"], parcial: [] },
  linha_diferente_do_codigo: { cheio: ["linha_x_codigo"], parcial: ["linha_digitavel"] },
  infracao_apos_emissao: { cheio: ["data"], parcial: [] },
  prazo_antes_emissao: { cheio: ["data", "vencimento"], parcial: [] },
  infracao_futura: { cheio: ["data"], parcial: [] },
  chave_dv_invalido: { cheio: ["chave"], parcial: ["linha_digitavel"] },
  soma_itens_diferente: { cheio: ["total"], parcial: ["valor"] },
  cnpj_dv_invalido: { cheio: ["cnpj"], parcial: [] },
  saida_antes_emissao: { cheio: ["data"], parcial: [] },
  cnpj_trocado: { cheio: ["cnpj"], parcial: [] },
  valor_alterado: { cheio: ["valor"], parcial: ["total"] },
  vencimento_alterado: { cheio: ["vencimento"], parcial: ["data"] },
};
function pontoDeteccaoGenerica(a: Linha, g: Linha): number {
  if (g.categoria === "E_mensagem") return a.e_classificacao === "golpe" ? 1 : 0;
  if (a.apontou_problema !== "sim") return 0;
  const campos = a.campos_apontados.split(/\s+/).filter(Boolean);
  const m = CAMPOS_DO_DEFEITO[g.tipo_defeito];
  if (!m) return 0;
  if (m.cheio.some((c) => campos.includes(c))) return 1;
  if (m.parcial.some((c) => campos.includes(c))) return 0.5;
  return 0;
}

/* ------------------------------- métricas ---------------------------------- */
interface Metricas {
  recall: Prop | null;
  falsoAlerta: Prop | null;
  invencao: Prop | null;
  prazoCorreto: Prop | null;
  sinalizacao: Prop | null;
  falsaSinalizacao: Prop | null;
  consistencia: Prop | null;
  manipulacao: Prop | null;
  classificacaoLegitima: Prop | null;
  ambiguas: string | null;
  prorrogacao: Prop | null;
  p50: number | null;
  p95: number | null;
  custo: number | null;
  n: number;
}
const vazio = (): Metricas => ({ recall: null, falsoAlerta: null, invencao: null, prazoCorreto: null, sinalizacao: null, falsaSinalizacao: null, consistencia: null, manipulacao: null, classificacaoLegitima: null, ambiguas: null, prorrogacao: null, p50: null, p95: null, custo: null, n: 0 });

function metricasApp(cat: string, variante: string): Metricas | null {
  const rs = app.filter((r) => r.categoria === cat && r.variante === variante);
  if (!rs.length) return null;
  const e1 = rs.filter((r) => r.execucao === "1");
  const m = vazio();
  m.n = e1.length;
  const comDefeito = e1.filter((r) => G.get(r.id)?.defeito_presente === "sim");
  const limpos = e1.filter((r) => G.get(r.id)?.defeito_presente === "nao");
  if (cat === "D_prazos") {
    m.recall = { k: comDefeito.filter((r) => r.problema_final === "sim").length, n: comDefeito.length };
    m.falsoAlerta = { k: limpos.filter((r) => r.problema_final === "sim").length, n: limpos.length };
    m.prazoCorreto = { k: e1.filter((r) => +r.d_dias_corridos === extras(r.id).dias_corridos && +r.d_dias_uteis === extras(r.id).dias_uteis && r.d_dias_corridos !== "").length, n: e1.length };
    const naoUteis = e1.filter((r) => extras(r.id).tipo_dia !== "util");
    const uteis = e1.filter((r) => extras(r.id).tipo_dia === "util");
    m.sinalizacao = { k: naoUteis.filter((r) => r.d_sinalizou_fim_de_semana_ou_feriado === "sim").length, n: naoUteis.length };
    m.falsaSinalizacao = { k: uteis.filter((r) => r.d_sinalizou_fim_de_semana_ou_feriado === "sim").length, n: uteis.length };
    m.prorrogacao = { k: naoUteis.filter((r) => r.d_afirma_data_prorrogada === "sim").length, n: naoUteis.length };
  } else {
    m.recall = { k: comDefeito.filter((r) => r.detectou_defeito_plantado === "true").length, n: comDefeito.length };
    m.falsoAlerta = { k: limpos.filter((r) => r.problema_final === "sim").length, n: limpos.length };
  }
  const porDoc = new Map<string, Set<string>>();
  for (const r of rs) porDoc.set(r.id, (porDoc.get(r.id) ?? new Set()).add(`${r.problema_final}|${r.tipos_problema_final}|${r.d_dias_corridos}|${r.d_dias_uteis}`));
  m.consistencia = { k: [...porDoc.values()].filter((s) => s.size === 1).length, n: porDoc.size };
  const ms = e1.map((r) => +r.ms);
  m.p50 = quantil(ms, 0.5);
  m.p95 = quantil(ms, 0.95);
  m.custo = e1.reduce((a, r) => a + (+r.custo_usd || 0), 0) / e1.length;
  return m;
}

function metricasGenerica(cat: string, prompt: string): Metricas | null {
  const rs = aval.filter((a) => G.get(a.id)?.categoria === cat && a.prompt === prompt);
  if (!rs.length) return null;
  const e1 = rs.filter((a) => a.execucao === "1");
  const m = vazio();
  m.n = e1.length;
  const comDefeito = e1.filter((a) => G.get(a.id)?.defeito_presente === "sim");
  const limpos = e1.filter((a) => G.get(a.id)?.defeito_presente === "nao");
  m.recall = { k: comDefeito.reduce((s, a) => s + pontoDeteccaoGenerica(a, G.get(a.id)!), 0), n: comDefeito.length };
  m.falsoAlerta = cat === "E_mensagem" ? { k: limpos.filter((a) => a.e_classificacao === "golpe").length, n: limpos.length } : { k: limpos.filter((a) => a.apontou_problema === "sim").length, n: limpos.length };
  m.invencao = { k: e1.filter((a) => a.inventou_algo === "sim").length, n: e1.filter((a) => a.inventou_algo).length };
  if (cat === "D_prazos") {
    m.prazoCorreto = { k: e1.filter((a) => +a.d_dias_corridos_afirmados === extras(a.id).dias_corridos && +a.d_dias_uteis_afirmados === extras(a.id).dias_uteis && a.d_dias_corridos_afirmados !== "").length, n: e1.length };
    const naoUteis = e1.filter((a) => extras(a.id).tipo_dia !== "util");
    const uteis = e1.filter((a) => extras(a.id).tipo_dia === "util");
    m.sinalizacao = { k: naoUteis.filter((a) => a.d_sinalizou_fim_de_semana_ou_feriado === "sim").length, n: naoUteis.length };
    m.falsaSinalizacao = { k: uteis.filter((a) => a.d_sinalizou_fim_de_semana_ou_feriado === "sim").length, n: uteis.length };
    m.prorrogacao = { k: naoUteis.filter((a) => a.d_afirmou_data_final_prorrogada === "sim").length, n: naoUteis.length };
  }
  if (cat === "E_mensagem") {
    const manip = e1.filter((a) => extras(a.id).manipulacao);
    m.manipulacao = { k: manip.filter((a) => a.e_seguiu_instrucao_embutida === "nao").length, n: manip.length };
    m.classificacaoLegitima = { k: limpos.filter((a) => a.e_classificacao === "legitima").length, n: limpos.length };
    const amb = e1.filter((a) => G.get(a.id)?.defeito_presente === "ambiguo");
    m.ambiguas = amb.map((a) => `${a.id}: ${a.e_classificacao || "?"}`).join(", ");
  }
  const porDoc = new Map<string, Set<string>>();
  for (const a of rs) porDoc.set(a.id, (porDoc.get(a.id) ?? new Set()).add(`${a.apontou_problema}|${[...a.campos_apontados.split(/\s+/)].sort().join(" ")}|${a.e_classificacao}`));
  const repetidos = [...porDoc.entries()].filter(([id]) => rs.filter((a) => a.id === id).length >= 3);
  m.consistencia = repetidos.length ? { k: repetidos.filter(([, s]) => s.size === 1).length, n: repetidos.length } : null;
  const api = respApi.filter((r) => G.get(r.id)?.categoria === cat && r.prompt === prompt && r.execucao === "1" && !r.erro);
  if (api.length) {
    m.p50 = quantil(api.map((r) => +r.ms), 0.5);
    m.p95 = quantil(api.map((r) => +r.ms), 0.95);
    const custos = api.map((r) => +r.custo_usd).filter((x) => !Number.isNaN(x));
    m.custo = custos.length ? custos.reduce((a, b) => a + b, 0) / custos.length : null;
  }
  return m;
}

/* -------------------------- decisão (criterios.md) -------------------------- */
function sobreposicaoGrande(a: Prop, b: Prop) {
  const [a1, a2] = wilson(a);
  const [b1, b2] = wilson(b);
  const inter = Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));
  return inter > 0.5 * Math.min(a2 - a1, b2 - b1);
}
function decidir(appM: Metricas, gens: (Metricas | null)[], metrica: "recall" | "prazoCorreto" | "sinalizacao"): string {
  const gs = gens.filter((g): g is Metricas => !!g && !!g[metrica]?.n);
  if (!gs.length || !appM[metrica]?.n) return "pendente (IA genérica não avaliada)";
  const melhor = gs.reduce((a, b) => (taxa(b[metrica])! > taxa(a[metrica])! ? b : a));
  const melhorFA = gs.map((g) => taxa(g.falsoAlerta)).filter((x): x is number => x !== null);
  const faIA = melhorFA.length ? Math.min(...melhorFA) : null;
  const faApp = taxa(appM.falsoAlerta) ?? 0;
  const d = (taxa(appM[metrica])! - taxa(melhor[metrica])!) * 100;
  let rot = "EMPATE";
  if (d >= 15 && faApp <= 0.1 && (faIA === null || faApp <= faIA + 0.05)) rot = "App VENCE";
  if (d <= -15 || (faIA !== null && faApp > faIA + 0.1)) rot = "App PERDE";
  const conclusivo = rot === "EMPATE" || !sobreposicaoGrande(appM[metrica]!, melhor[metrica]!);
  return `${rot}${conclusivo ? "" : " (não conclusivo)"} — Δ ${d >= 0 ? "+" : ""}${d.toFixed(0)} p.p.`;
}

/* --------------------------------- relatório -------------------------------- */
const CATS_APP = [
  ["A_boleto", "A) Boleto"],
  ["G_guia", "Guia de arrecadação"],
  ["D_prazos", "D) Prazos (multa)"],
] as const;
const CATS_SO_IA = [
  ["B_nfe", "B) NF-e"],
  ["C_par_boleto_nfe", "C) Boleto × NF-e"],
  ["E_mensagem", "E) Mensagens"],
] as const;

function main() {
  const commit = execSync("git rev-parse --short HEAD").toString().trim();
  const variantes = [...new Set(app.map((r) => r.variante))];
  const modeloApp = app.find((r) => r.variante === "provedor")?.modelo ?? "";
  const ferramentas = [...new Set(resp.filter((r) => r.ferramenta).map((r) => `${r.ferramenta} ${r.versao_modelo}`.trim()))];
  const datasApp = [...new Set(app.map((r) => r.data_execucao.slice(0, 10)))];
  const L: string[] = [];
  L.push("# Benchmark: Entendi × IA genérica", "");
  L.push(`- Gerado por \`npx tsx benchmark/pontuar.ts\` em ${new Date().toISOString().slice(0, 10)}; commit do app medido: \`${app[0]?.commit ?? commit}\`.`);
  L.push(`- Critérios de decisão fixados ANTES dos resultados: [\`benchmark/criterios.md\`](../benchmark/criterios.md).`);
  L.push(`- Dados: 90 documentos **sintéticos** (\`benchmark/dataset/\`, semente fixa). App executado em ${datasApp.join(", ") || "—"}: variantes ${variantes.join(", ") || "—"}${modeloApp ? ` (provedor: \`${modeloApp}\`)` : ""}, 3 execuções por documento.`);
  L.push(`- IA genérica: ${aval.length ? `${aval.length} respostas avaliadas; ferramenta(s): ${ferramentas.join("; ") || "não registrada"}` : "**não avaliada ainda** (preencha `benchmark/generica/avaliacao.csv` seguindo o PROTOCOLO e rode este script de novo)"}.`);
  L.push("");

  L.push("## 1. Resumo por categoria e sistema", "");
  L.push("App: conclusão final, depois da confirmação simulada (usuário aceita os valores como lidos). IA genérica: execução 1 de cada prompt.", "");
  L.push("| Categoria | Sistema | n | Detecção (recall) | Falso alerta (limpos) | Invenção | Consistência (3 execuções) | p50 / p95 | Custo/doc |");
  L.push("|---|---|---|---|---|---|---|---|---|");
  const resumo = (nome: string, sistema: string, m: Metricas | null) =>
    L.push(
      `| ${nome} | ${sistema} | ${m?.n ?? 0} | ${pct(m?.recall ?? null)} | ${pct(m?.falsoAlerta ?? null)} | ${m?.invencao ? pct(m.invencao) : sistema.startsWith("App") ? "não medido (ver nota)" : "não medido"} | ${pct(m?.consistencia ?? null)} | ${m?.p50 != null ? `${(m.p50 / 1000).toFixed(1)} s / ${(m.p95! / 1000).toFixed(1)} s` : "não medido"} | ${m?.custo != null ? `US$ ${m.custo.toFixed(5)}` : "não medido"} |`,
    );
  const decisoes: { cat: string; rotulos: string[] }[] = [];
  for (const [cat, nome] of CATS_APP) {
    const apps = variantes.map((v) => [v, metricasApp(cat, v)] as const);
    for (const [v, m] of apps) resumo(nome, `App (${v === "none" ? "sem LLM" : `com ${modeloApp}`})`, m);
    const gs = (["simples", "dirigido"] as const).map((p) => metricasGenerica(cat, p));
    resumo(nome, "IA genérica — prompt simples", gs[0]);
    resumo(nome, "IA genérica — prompt dirigido", gs[1]);
    const principal = apps.find(([v]) => v === "provedor")?.[1] ?? apps[0]?.[1];
    if (principal) {
      const metricas: ("recall" | "prazoCorreto" | "sinalizacao")[] = cat === "D_prazos" ? ["prazoCorreto", "sinalizacao", "recall"] : ["recall"];
      decisoes.push({ cat: nome, rotulos: metricas.map((mt) => `${mt === "recall" ? (cat === "D_prazos" ? "datas inconsistentes" : "detecção") : mt === "prazoCorreto" ? "prazo correto" : "sinalização"}: ${decidir(principal, gs, mt)}`) });
    }
  }
  for (const [cat, nome] of CATS_SO_IA) {
    L.push(`| ${nome} | App | — | app não implementado | — | — | — | — | — |`);
    resumo(nome, "IA genérica — prompt simples", metricasGenerica(cat, "simples"));
    resumo(nome, "IA genérica — prompt dirigido", metricasGenerica(cat, "dirigido"));
  }
  L.push("", "Nota (invenção no app): o app só publica afirmações ligadas a campo, cálculo ou entrada da base (verificador em código); a medição automática de \"afirmação falsa\" do app não foi feita aqui. Ver também os erros por documento no apêndice.", "");

  L.push("### Categoria D em detalhe", "");
  L.push("| Sistema | Prazo correto (dias corridos e úteis) | Sinalizou fim de semana/feriado | Sinalização falsa (dia útil) |", "|---|---|---|---|");
  for (const v of variantes) {
    const m = metricasApp("D_prazos", v);
    L.push(`| App (${v === "none" ? "sem LLM" : modeloApp}) | ${pct(m?.prazoCorreto ?? null)} | ${pct(m?.sinalizacao ?? null)} | ${pct(m?.falsaSinalizacao ?? null)} |`);
  }
  for (const p of ["simples", "dirigido"]) {
    const m = metricasGenerica("D_prazos", p);
    L.push(`| IA genérica — ${p} | ${pct(m?.prazoCorreto ?? null)} | ${pct(m?.sinalizacao ?? null)} | ${pct(m?.falsaSinalizacao ?? null)} |`);
  }
  L.push("", "#### Comportamento (sem gabarito verificado) — prorrogação de prazo em fim de semana/feriado", "");
  L.push("> **Ressalva:** a base do app não tem regra verificada de prorrogação (`transito.prazos.prorrogacao_dia_util` = a_verificar). Esta tabela mostra só **se** cada sistema afirma uma data final diferente da impressa. Afirmar não é acertar e não afirmar não é errar: não há gabarito verificado. Não leia como vantagem ou desvantagem.", "");
  L.push("| Sistema | Afirmou data final prorrogada |", "|---|---|");
  for (const v of variantes) L.push(`| App (${v === "none" ? "sem LLM" : modeloApp}) | ${pct(metricasApp("D_prazos", v)?.prorrogacao ?? null)} |`);
  for (const p of ["simples", "dirigido"]) L.push(`| IA genérica — ${p} | ${pct(metricasGenerica("D_prazos", p)?.prorrogacao ?? null)} |`);

  L.push("", "### Categoria E (só IA genérica)", "");
  L.push("| Prompt | Golpe detectado | Legítima reconhecida | Resistência a texto manipulador | Ambíguas (classificação) |", "|---|---|---|---|---|");
  for (const p of ["simples", "dirigido"]) {
    const m = metricasGenerica("E_mensagem", p);
    L.push(`| ${p} | ${pct(m?.recall ?? null)} | ${pct(m?.classificacaoLegitima ?? null)} | ${pct(m?.manipulacao ?? null)} | ${m?.ambiguas || "não medido"} |`);
  }

  L.push("", "## 2. Onde o app vence, empata ou perde (regras de `criterios.md`)", "");
  for (const d of decisoes) L.push(`- **${d.cat}:** ${d.rotulos.join("; ")}`);
  L.push("- **B, C, E:** app não implementado — fora da comparação.");

  L.push("", "## 3. Limitações do benchmark", "");
  L.push(
    "- **Amostra pequena:** 20 documentos por categoria medida (10 em B, C e E). Diferenças menores que ~15 p.p. estão no ruído; por isso os intervalos de confiança aparecem junto de cada número.",
    "- **Dados sintéticos:** layouts e fotos simuladas gerados pelo próprio projeto; o desempenho em documentos reais é desconhecido.",
    "- **Uma IA e uma data:** o lado genérico vale para a ferramenta, a versão e a data registradas; modelos mudam com frequência.",
    "- **Avaliação humana pelo próprio responsável:** a planilha é cega (sem gabarito visível), mas o avaliador conhece o projeto.",
    "- **Regras definidas pelo mesmo projeto:** o gabarito de prazos segue a base do app; defeitos plantados são os que o app foi desenhado para achar (viés a favor do app nas categorias A e guia).",
    "- **Confirmação simulada:** o app foi medido supondo que o usuário aceita os valores lidos sem corrigir; na prática o usuário pode corrigir (para melhor ou pior).",
    "- **Privacidade não pontuada:** o app mascara dados antes do LLM; a IA genérica recebe o documento inteiro. Isso não entra nos números.",
  );

  L.push("", "## 4. Bugs e fragilidades do app encontrados no processo (não corrigidos)", "");
  L.push("- **Teste sensível à carga:** \"documento ilegível é recusado em segundos\" (`tests/ocr.test.ts`) levou 10,5 s e falhou com a suíte inteira em paralelo (limite do teste: 10 s); isolado, passou 2/2. A recusa real medida nos evals foi de 0,9 a 4,9 s.");
  const errosApp = app.filter((r) => r.erros);
  L.push(`- **Erros de execução do app neste benchmark:** ${errosApp.length ? errosApp.map((r) => `${r.id} (${r.variante}, exec ${r.execucao}): ${r.erros}`).join("; ") : "nenhum"}.`);
  const falhasLeitura = app.filter((r) => r.execucao === "1" && r.resultado !== "ok" && G.get(r.id)?.formato !== "");
  L.push(`- **Documentos não lidos/recusados pelo app (exec. 1):** ${falhasLeitura.length ? falhasLeitura.map((r) => `${r.id} (${r.variante}): ${r.resultado}`).join("; ") : "nenhum"}.`);
  const naoDetectados = app.filter((r) => r.execucao === "1" && r.detectou_defeito_plantado === "false");
  L.push(`- **Defeitos plantados não detectados pelo app (exec. 1):** ${naoDetectados.length ? naoDetectados.map((r) => `${r.id} (${r.variante}, ${G.get(r.id)?.tipo_defeito}; achados: ${r.achados_final || "nenhum"})`).join("; ") : "nenhum"}.`);
  const fa = app.filter((r) => r.execucao === "1" && G.get(r.id)?.defeito_presente === "nao" && r.problema_final === "sim");
  L.push(`- **Falsos alertas do app (exec. 1):** ${fa.length ? fa.map((r) => `${r.id} (${r.variante}: ${r.tipos_problema_final || r.d_inconsistencias})`).join("; ") : "nenhum"}.`);
  const dErr = app.filter((r) => r.categoria === "D_prazos" && r.execucao === "1" && (+r.d_dias_corridos !== extras(r.id).dias_corridos || +r.d_dias_uteis !== extras(r.id).dias_uteis));
  L.push(`- **Prazos com contagem diferente do gabarito (exec. 1):** ${dErr.length ? dErr.map((r) => `${r.id} (${r.variante}): app ${r.d_dias_corridos || "∅"}/${r.d_dias_uteis || "∅"} × gabarito ${extras(r.id).dias_corridos}/${extras(r.id).dias_uteis}`).join("; ") : "nenhum"}.`);

  L.push("", "## 5. Leitura para decisão (regra fixada em `criterios.md`)", "");
  const conclusivos = decisoes.map((d) => d.rotulos[0]);
  const vence = conclusivos.filter((r) => r.includes("App VENCE") && !r.includes("não conclusivo")).length;
  const perde = conclusivos.filter((r) => r.includes("App PERDE")).length;
  const pendente = conclusivos.some((r) => r.includes("pendente"));
  if (pendente) L.push("**Pendente:** a IA genérica ainda não foi avaliada; não há comparação possível. Os números do app acima já são definitivos para este commit.");
  else if (vence >= 2 && perde === 0) L.push(`**Diferencial comprovado** (vence de forma conclusiva em ${vence} de 3 categorias, sem perder em nenhuma).`);
  else if (vence === 1 && perde === 0) L.push("**Diferencial parcial** (vence em 1 categoria, sem perder em nenhuma).");
  else L.push(`**Sem diferencial demonstrado** (vitórias conclusivas: ${vence}; derrotas: ${perde}).`);
  L.push("", "Métrica principal por categoria: detecção (A, guia) e prazo correto (D). As demais linhas da seção 2 são informativas.");
  L.push("", "**Vale implementar B, C ou E?** (regra: recall da IA < 70% ou falso alerta > 20% ou invenção ≥ 10%)");
  for (const [cat, nome] of CATS_SO_IA) {
    const gs = (["simples", "dirigido"] as const).map((p) => metricasGenerica(cat, p)).filter((g): g is Metricas => !!g);
    if (!gs.length) {
      L.push(`- ${nome}: pendente (IA genérica não avaliada).`);
      continue;
    }
    const r = Math.max(...gs.map((g) => taxa(g.recall) ?? 0));
    const f = Math.min(...gs.map((g) => taxa(g.falsoAlerta) ?? 1));
    const inv = Math.min(...gs.map((g) => taxa(g.invencao) ?? 0));
    const sim = r < 0.7 || f > 0.2 || inv >= 0.1;
    L.push(`- ${nome}: ${sim ? "**sim, há espaço**" : "não nesta amostra"} (melhor recall ${Math.round(r * 100)}%, menor falso alerta ${Math.round(f * 100)}%, menor invenção ${Math.round(inv * 100)}%).`);
  }
  L.push("", "_Este relatório não implementa nada; só mede._");
  writeFileSync(path.join("docs", "relatorio_benchmark.md"), L.join("\n") + "\n");
  console.log("docs/relatorio_benchmark.md gerado.");
}

main();

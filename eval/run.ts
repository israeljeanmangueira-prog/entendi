/**
 * Roda o pipeline sobre os casos sintéticos e reporta métricas por campo.
 *
 *   npm run eval                    -> variante B: OCR local + regex/templates (sem rede, sem cota)
 *   npm run eval:a                  -> variante A: OCR local + Gemini, classificar+extrair numa chamada
 *   npm run eval:a -- --separado    -> variante A com classificar e extrair em chamadas separadas
 *   npm run eval:comparar           -> junta os relatórios em eval/resultados/comparacao.md
 *
 *   --caso=na-01    roda um caso só
 *   --recomecar     ignora o checkpoint e começa do zero
 *
 * RETOMÁVEL: cada caso concluído é gravado em eval/resultados/checkpoint-<variante>.json. Se a cota diária
 * do Gemini acabar, o script para, guarda o que já fez, e a próxima execução continua do caso seguinte.
 * RESPEITA O LIMITE: usa o mesmo limitador do app (GEMINI_RPM / GEMINI_RPD), esperando vaga em vez de desistir.
 *
 * Só documentos SINTÉTICOS (eval/casos). No plano gratuito, o Google pode usar o que for enviado.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { carregarBase } from "@/lib/knowledge/base";
import { carregarPrecos, custoDaChamada } from "@/lib/config/precos";
import { AVISO_MODO_TESTE, chaveDoProvedor, lerConfig } from "@/lib/config";
import { clienteMulta } from "@/lib/llm/clienteMulta";
import { criarProvedor, novoCompartilhado, transporteDe, type LLMProvider } from "@/lib/providers";
import { criarClienteHeuristico } from "@/lib/llm/heuristico";
import { ErroLLM, type ClienteLLM } from "@/lib/llm/tipos";
import { ContadorUso } from "@/lib/llm/uso";
import { analisarDocumento } from "@/lib/pipeline/analisar";
import { explicarCaso } from "@/lib/pipeline/explicar";
import { normalizarTexto } from "@/lib/pipeline/extract";
import { vazamentos } from "@/lib/pipeline/redact";
import { NOMES_CAMPOS, type CamposNormalizados, type NomeCampo } from "@/lib/schemas";
import type { CampoGabarito, CasoGabarito } from "./gerador/gerar";

process.env.ENTENDI_SILENT_LOG = "1";

const arg = (nome: string) => process.argv.find((a) => a.startsWith(`--${nome}=`))?.slice(nome.length + 3);
const flag = (nome: string) => process.argv.includes(`--${nome}`);

const DIR = path.join(process.cwd(), "eval");
const DIR_RES = path.join(DIR, "resultados");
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

/* ------------------------------ tipos do relatório ------------------------- */
interface ResultadoCaso {
  id: string;
  descricao: string;
  tipo_esperado: string;
  resultado: string; // ok | plugin_<id> (outro plugin) | nao_suportado | ilegivel | erro_interno | arquivo_invalido
  classificacao: string | null;
  ocr_metodo: string | null;
  ocr_variante: string | null;
  ocr_confianca: number | null;
  campos?: Record<string, { esperado: string | null; obtido: string | null; certo: boolean; status: string; confianca: number }>;
  inconsistencias_detectadas?: { campo: string; detectada: boolean }[];
  vazamentos: string[];
  explicacao?: { aceitas: number; omitidas: number; motivos: string[]; via_templates: boolean };
  /** erros do LLM neste caso (códigos fixos, sem conteúdo) */
  erros_llm: string[];
  /** motivo de fallback do pipeline (ex.: privacidade = redação insegura, só regras) */
  fallback?: string | null;
  chamadas: {
    analisar: number;
    explicar: number;
    cache: number;
    novas_tentativas: number;
    tokens_entrada?: number;
    tokens_saida?: number;
    /** tokens deste caso por modelo (para o custo) */
    tokens_por_modelo?: Record<string, { entrada: number; saida: number }>;
  };
  ms: number;
}

interface Execucao {
  variante: string;
  llm: string;
  hoje: string;
  combinado: boolean;
  resultados: Record<string, ResultadoCaso>;
}

/** Guarda os códigos de erro do LLM, para o eval distinguir "cota acabou" de "o modelo errou". */
function rastreado(c: ClienteLLM, erros: string[]): ClienteLLM {
  const env =
    <A extends unknown[], R>(f: (...a: A) => Promise<R>) =>
    async (...a: A): Promise<R> => {
      try {
        return await f(...a);
      } catch (e) {
        erros.push(e instanceof ErroLLM ? e.codigo : "desconhecido");
        throw e;
      }
    };
  return {
    nome: c.nome,
    classificar: env(c.classificar),
    extrair: env(c.extrair),
    classificarEExtrair: env(c.classificarEExtrair),
    explicar: env(c.explicar),
  };
}

/* ------------------------------------ run ---------------------------------- */
async function rodar() {
  const varA = flag("a");
  const combinado = !flag("separado");
  // --caso=na-01 (um) ou --casos=na-03,na-07 (lista)
  const lista = (arg("casos") ?? arg("caso"))?.split(",").map((s) => s.trim()).filter(Boolean);
  const filtro = lista ? (lista.length === 1 ? lista[0] : `lista${lista.length}`) : undefined;
  // o modelo entra no nome: rodadas com modelos diferentes não se sobrescrevem
  const cfgModelos = lerConfig();
  const modelos = cfgModelos.LLM_MODEL_EXPLAIN && cfgModelos.LLM_MODEL_EXPLAIN !== cfgModelos.LLM_MODEL_EXTRACT
    ? `${cfgModelos.LLM_MODEL_EXTRACT}+${cfgModelos.LLM_MODEL_EXPLAIN}`
    : (cfgModelos.LLM_MODEL_EXTRACT ?? "sem-modelo");
  const variante = varA ? `A-${combinado ? "combinado" : "separado"}-${modelos.replace(/[^a-z0-9.+-]/gi, "_")}` : "B";
  const uso = new ContadorUso();
  const erros: string[] = [];

  let base_llm: ClienteLLM;
  let prov: LLMProvider | null = null;
  if (varA) {
    const cfg = lerConfig();
    if (cfg.LLM_PROVIDER === "none" || !chaveDoProvedor(cfg) || !cfg.LLM_MODEL_EXTRACT) {
      console.error("Variante A precisa de LLM_PROVIDER (gemini|anthropic), a chave do provedor e LLM_MODEL_EXTRACT no .env.local (veja o README).");
      process.exit(2);
    }
    if (cfg.LLM_ENV === "test") console.warn(`${AVISO_MODO_TESTE}
`);
    // no eval: esperar a vaga do limitador e insistir mais em 503 (sobrecarga) é melhor que cair no fallback
    const cfgEval = { ...cfg, LLM_MAX_WAIT_MS: 10 * 60_000, LLM_MAX_ATTEMPTS: Math.max(cfg.LLM_MAX_ATTEMPTS, 6), LLM_CIRCUIT_FAILURES: 12 };
    prov = criarProvedor({ cfg: cfgEval, transporte: transporteDe(cfgEval), compartilhado: novoCompartilhado(cfgEval), usoGlobal: uso });
    base_llm = clienteMulta(prov);
    console.log(`Variante ${variante}: ${cfg.LLM_PROVIDER}:${modelos} | limites locais ${cfg.LLM_RATE_LIMIT_RPM}/min, ${cfg.LLM_DAILY_BUDGET}/dia
`);
  } else {
    base_llm = criarClienteHeuristico();
  }
  const llm = rastreado(base_llm, erros);

  mkdirSync(DIR_RES, { recursive: true });
  const arqCheckpoint = path.join(DIR_RES, `checkpoint-${variante}${filtro ? `-${filtro}` : ""}.json`);
  let exec: Execucao = { variante, llm: llm.nome, hoje: gab.hoje, combinado, resultados: {} };
  if (existsSync(arqCheckpoint) && !flag("recomecar")) {
    exec = JSON.parse(readFileSync(arqCheckpoint, "utf8")) as Execucao;
    // casos em que a API ficou fora do ar são refeitos na retomada
    for (const [id, r] of Object.entries(exec.resultados)) if (r.resultado === "indisponivel_api") delete exec.resultados[id];
    console.log(`Retomando: ${Object.keys(exec.resultados).length} casos já concluídos.\n`);
  }

  const base = carregarBase();
  const casos = gab.casos.filter((c) => !lista || lista.includes(c.id));
  let parouPorCota = false;

  let tentativaCaso = 1;
  let u0 = { ch: 0, ca: 0, nt: 0, te: 0, ts: 0, pm: {} as Record<string, { tokensEntrada: number; tokensSaida: number }> };
  for (let idx = 0; idx < casos.length; idx++) {
    const caso = casos[idx];
    if (exec.resultados[caso.id]) continue;
    const t0 = Date.now();
    erros.length = 0;
    // nas repetições do mesmo caso, as chamadas continuam contando a partir da 1ª tentativa
    if (tentativaCaso === 1) {
      const t = prov?.usage();
      u0 = { ch: uso.total("chamada"), ca: uso.total("cache"), nt: uso.total("nova_tentativa"), te: t?.tokensEntrada ?? 0, ts: t?.tokensSaida ?? 0, pm: t?.porModelo ?? {} };
    }
    const bytes = new Uint8Array(readFileSync(path.join(DIR, "casos", caso.arquivo)));
    const { resposta, diag } = await analisarDocumento(bytes, llm, gab.hoje, { base, combinado });
    const antesExplicar = uso.total("chamada");
    const chAnalisar = antesExplicar - u0.ch;

    const r: ResultadoCaso = {
      id: caso.id,
      descricao: caso.descricao,
      tipo_esperado: caso.tipo_esperado,
      // outro plugin (boleto, guia, genérico) = não tratou como multa: conta como recusa certa para "outro"
      resultado: resposta.ok ? (resposta.fluxo === "multa" ? "ok" : `plugin_${resposta.plugin}`) : resposta.motivo,
      classificacao: diag.classificacao?.tipo ?? null,
      ocr_metodo: diag.ocr?.metodo ?? (diag.erroOCR ? `erro_ocr_${diag.erroOCR}` : null),
      ocr_variante: diag.ocr?.variante ?? null,
      ocr_confianca: diag.ocr ? Math.round(diag.ocr.confianca * 100) / 100 : null,
      vazamentos: diag.textoEnviado ? vazamentos(diag.textoEnviado, caso.pii) : [],
      erros_llm: [],
      fallback: diag.fallback ?? null,
      chamadas: { analisar: chAnalisar, explicar: 0, cache: 0, novas_tentativas: 0, tokens_entrada: 0, tokens_saida: 0 },
      ms: 0,
    };
    if (resposta.ok && resposta.fluxo === "multa" && caso.campos) {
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
    if (caso.campos && !erros.includes("cota_esgotada")) {
      const antes = erros.length;
      const { resposta: ex, rejeicoes } = await explicarCaso(caso.campos, llm, gab.hoje, base);
      if (ex.ok) {
        const aceitas = Object.values(ex.explicacao).reduce((a, s) => a + s.length, 0);
        r.explicacao = { aceitas, omitidas: ex.afirmacoes_omitidas, motivos: rejeicoes.map((x) => x.motivo), via_templates: erros.length > antes };
      }
    }
    r.chamadas.explicar = uso.total("chamada") - antesExplicar;
    r.chamadas.cache = uso.total("cache") - u0.ca;
    r.chamadas.novas_tentativas = uso.total("nova_tentativa") - u0.nt;
    r.chamadas.tokens_entrada = (prov?.usage().tokensEntrada ?? 0) - u0.te;
    r.chamadas.tokens_saida = (prov?.usage().tokensSaida ?? 0) - u0.ts;
    const pmAgora = prov?.usage().porModelo ?? {};
    r.chamadas.tokens_por_modelo = Object.fromEntries(
      Object.entries(pmAgora).map(([m, v]) => [m, { entrada: v.tokensEntrada - (u0.pm[m]?.tokensEntrada ?? 0), saida: v.tokensSaida - (u0.pm[m]?.tokensSaida ?? 0) }]),
    );
    r.erros_llm = [...erros];
    r.ms = Date.now() - t0;

    if (erros.includes("cota_esgotada")) {
      // o caso ficou pela metade: não grava, para ser refeito na próxima execução
      parouPorCota = true;
      console.log(`\nCota diária do Gemini esgotada no caso ${caso.id}. Progresso salvo; rode de novo depois da meia-noite (horário do Pacífico).`);
      break;
    }
    // API fora do ar (503 persistente) mede a disponibilidade do Google, não a qualidade: repete o caso inteiro
    if (varA && erros.includes("indisponivel")) {
      if (tentativaCaso < 3) {
        console.log(`${caso.id.padEnd(34)} API indisponível (tentativa ${tentativaCaso}/3); repetindo em 30 s`);
        tentativaCaso++;
        idx--;
        await new Promise((res) => setTimeout(res, 30_000));
        continue;
      }
      r.resultado = "indisponivel_api";
    }
    tentativaCaso = 1;
    exec.resultados[caso.id] = r;
    writeFileSync(arqCheckpoint, JSON.stringify(exec, null, 2));
    process.stdout.write(
      `${caso.id.padEnd(34)} ${r.resultado.padEnd(14)} chamadas=${r.chamadas.analisar}+${r.chamadas.explicar}${r.erros_llm.length ? ` erros=${r.erros_llm.join(",")}` : ""} ${r.ms}ms\n`,
    );
  }

  const feitos = casos.filter((c) => exec.resultados[c.id]).map((c) => exec.resultados[c.id]);
  const rel = relatorio(exec, feitos, casos.length);
  const sufixo = `${variante}${filtro ? `-${filtro}` : ""}`;
  writeFileSync(path.join(DIR_RES, `relatorio-${sufixo}.md`), rel);
  writeFileSync(path.join(DIR_RES, `relatorio-${sufixo}.json`), JSON.stringify({ ...exec, resultados: feitos }, null, 2));
  console.log("\n" + rel);
  process.exit(parouPorCota ? 3 : 0);
}

/* --------------------------------- métricas -------------------------------- */
interface Metricas {
  indisponiveis: number;
  casos: number;
  total: number;
  porCampo: Record<string, { certos: number; atencao: number; silencioso: number; comCampos: number }>;
  suportados: number;
  recusaveis: number;
  recusaCerta: number;
  falsaRecusa: number;
  tipoCerto: number;
  incDetectadas: number;
  incEsperadas: number;
  casosComVazamento: number;
  itensVazados: number;
  itensPii: number;
  aceitas: number;
  omitidas: number;
  explicacoesViaTemplates: number;
  motivos: Record<string, number>;
  chamadasPorDoc: number;
  chamadasAnalisar: number;
  chamadasExplicar: number;
  novasTentativas: number;
  errosLlm: Record<string, number>;
  msMedio: number;
  p50ms: number;
  p95ms: number;
  /** maior tempo até recusar um documento ilegível */
  recusaIlegivelMs: number | null;
  tokensEntradaDoc: number;
  tokensSaidaDoc: number;
  /** USD por documento, pelos preços de config/pricing.json (null = preço não confirmado) */
  custoDoc: number | null;
  precosConsultadosEm: string | null;
}

function metricas(todos: ResultadoCaso[], totalCasos: number): Metricas {
  // casos em que a API ficou fora do ar não entram nas métricas de qualidade (são contados em "indisponiveis")
  const rs = todos.filter((r) => r.resultado !== "indisponivel_api");
  const ids = new Set(rs.map((r) => r.id));
  const gcasos = gab.casos.filter((c) => ids.has(c.id));
  const suportados = rs.filter((r) => r.tipo_esperado.startsWith("notificacao"));
  const recusaveis = rs.filter((r) => !r.tipo_esperado.startsWith("notificacao"));
  const porCampo: Metricas["porCampo"] = {};
  for (const nome of NOMES_CAMPOS) {
    const m = { certos: 0, atencao: 0, silencioso: 0, comCampos: 0 };
    for (const r of suportados) {
      const c = r.campos?.[nome];
      if (!c) continue;
      m.comCampos++;
      if (c.certo) m.certos++;
      if (c.status !== "ok") m.atencao++;
      if (!c.certo && c.status === "ok") m.silencioso++;
    }
    porCampo[nome] = m;
  }
  const motivos: Record<string, number> = {};
  rs.forEach((r) => r.explicacao?.motivos.forEach((m) => (motivos[m] = (motivos[m] ?? 0) + 1)));
  const errosLlm: Record<string, number> = {};
  rs.forEach((r) => r.erros_llm.forEach((e) => (errosLlm[e] = (errosLlm[e] ?? 0) + 1)));
  const soma = (f: (r: ResultadoCaso) => number) => rs.reduce((a, r) => a + f(r), 0);
  const inc = rs.flatMap((r) => r.inconsistencias_detectadas ?? []);
  return {
    indisponiveis: todos.length - rs.length,
    casos: rs.length,
    total: totalCasos,
    porCampo,
    suportados: suportados.length,
    recusaveis: recusaveis.length,
    recusaCerta: recusaveis.filter((r) => (r.tipo_esperado === "outro" ? r.resultado === "nao_suportado" || r.resultado.startsWith("plugin_") : r.resultado === "ilegivel" || r.resultado === "nao_suportado")).length,
    falsaRecusa: suportados.filter((r) => r.resultado !== "ok").length,
    tipoCerto: suportados.filter((r) => r.classificacao === r.tipo_esperado).length,
    incDetectadas: inc.filter((x) => x.detectada).length,
    incEsperadas: gcasos.reduce((a, c) => a + c.inconsistencias_esperadas.length, 0),
    casosComVazamento: rs.filter((r) => r.vazamentos.length).length,
    itensVazados: soma((r) => r.vazamentos.length),
    itensPii: gcasos.reduce((a, c) => a + c.pii.length, 0),
    aceitas: soma((r) => r.explicacao?.aceitas ?? 0),
    omitidas: soma((r) => r.explicacao?.omitidas ?? 0),
    explicacoesViaTemplates: rs.filter((r) => r.explicacao?.via_templates).length,
    motivos,
    chamadasPorDoc: soma((r) => r.chamadas.analisar + r.chamadas.explicar) / Math.max(1, rs.length),
    chamadasAnalisar: soma((r) => r.chamadas.analisar) / Math.max(1, rs.length),
    chamadasExplicar: soma((r) => r.chamadas.explicar) / Math.max(1, rs.length),
    novasTentativas: soma((r) => r.chamadas.novas_tentativas),
    errosLlm,
    msMedio: soma((r) => r.ms) / Math.max(1, rs.length),
    p50ms: quantil(rs.map((r) => r.ms), 0.5),
    p95ms: quantil(rs.map((r) => r.ms), 0.95),
    recusaIlegivelMs: rs.filter((r) => r.tipo_esperado === "ilegivel").reduce<number | null>((a, r) => Math.max(a ?? 0, r.ms), null),
    tokensEntradaDoc: soma((r) => r.chamadas.tokens_entrada ?? 0) / Math.max(1, rs.length),
    tokensSaidaDoc: soma((r) => r.chamadas.tokens_saida ?? 0) / Math.max(1, rs.length),
    ...custoMedio(rs),
  };
}

function quantil(xs: number[], q: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
}

/** Custo médio por documento: soma, por modelo, tokens x preço (preço por chamada aproximado pelo total do caso). */
function custoMedio(rs: ResultadoCaso[]): { custoDoc: number | null; precosConsultadosEm: string | null } {
  const tabela = carregarPrecos();
  let total = 0;
  let algum = false;
  let consultado: string | null = null;
  for (const r of rs) {
    for (const [modelo, t] of Object.entries(r.chamadas.tokens_por_modelo ?? {})) {
      if (!t.entrada && !t.saida) continue;
      const c = custoDaChamada(tabela, modelo, t.entrada, t.saida, gab.hoje);
      if (c === null) return { custoDoc: null, precosConsultadosEm: null };
      total += c;
      algum = true;
      consultado = tabela.modelos[modelo]?.consultado_em ?? consultado;
    }
  }
  return { custoDoc: algum ? total / Math.max(1, rs.length) : rs.length ? 0 : null, precosConsultadosEm: consultado };
}

const VOLUME_MENSAL = Number(arg("volume") ?? 10_000);

const pct = (a: number, b: number) => (b === 0 ? "—" : `${((100 * a) / b).toFixed(0)}% (${a}/${b})`);

function relatorio(exec: Execucao, rs: ResultadoCaso[], totalCasos: number): string {
  const m = metricas(rs, totalCasos);
  const L: string[] = [];
  L.push(`# Relatório de avaliação — variante ${exec.variante}`);
  L.push("");
  L.push(`- Extrator/LLM: \`${exec.llm}\``);
  L.push(`- Data de referência ("hoje"): ${exec.hoje}`);
  if (m.indisponiveis) L.push(`- **Casos excluídos por API indisponível (503 persistente): ${m.indisponiveis}**`);
  const rodados = m.casos + m.indisponiveis;
  L.push(`- Casos nas métricas: ${m.casos} de ${totalCasos}${rodados < totalCasos ? " — **INCOMPLETO** (rode de novo para continuar)" : m.indisponiveis ? " (rode de novo para refazer os indisponíveis)" : ""} (${m.suportados} notificações, ${m.recusaveis} que devem ser recusadas)`);
  L.push("");
  L.push("## Por campo (notificações suportadas)");
  L.push("");
  L.push("Acurácia conta como erro quando o pipeline recusou o documento. **Erro silencioso** = valor errado com status `ok` (o usuário não foi alertado): é a métrica mais perigosa.");
  L.push("");
  L.push("| Campo | Acurácia | Baixa confiança / atenção | Erro silencioso |");
  L.push("|---|---|---|---|");
  for (const nome of NOMES_CAMPOS) {
    const c = m.porCampo[nome];
    L.push(`| ${nome} | ${pct(c.certos, m.suportados)} | ${pct(c.atencao, c.comCampos)} | ${pct(c.silencioso, c.comCampos)} |`);
  }
  L.push("");
  L.push("## Classificação e recusa");
  L.push("");
  L.push(`- Recusa correta (outros documentos e ilegíveis): ${pct(m.recusaCerta, m.recusaveis)}`);
  L.push(`- Recusa indevida de notificação válida: ${pct(m.falsaRecusa, m.suportados)}`);
  L.push(`- Tipo de notificação correto (autuação × penalidade): ${pct(m.tipoCerto, m.suportados)}`);
  L.push(`- Campos com data inconsistente detectados: ${pct(m.incDetectadas, m.incEsperadas)}`);
  L.push("");
  L.push("## Privacidade (PII no texto que sai do servidor)");
  L.push("");
  L.push(`- Casos com algum vazamento: ${pct(m.casosComVazamento, m.casos)}`);
  L.push(`- Itens de PII vazados: ${pct(m.itensVazados, m.itensPii)}`);
  const comVaz = rs.filter((r) => r.vazamentos.length);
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
  L.push(`- Afirmações publicadas: ${m.aceitas}; omitidas pelo verificador (após 1 nova tentativa): ${m.omitidas}`);
  L.push(`- Motivos de rejeição: ${Object.keys(m.motivos).length ? Object.entries(m.motivos).map(([k, v]) => `${k}=${v}`).join(", ") : "nenhum"}`);
  L.push(`- Explicações que caíram nos templates por erro do LLM: ${m.explicacoesViaTemplates}`);
  L.push("");
  L.push("## Consumo");
  L.push("");
  L.push(`- Chamadas ao LLM por documento: ${m.chamadasPorDoc.toFixed(2)} (análise ${m.chamadasAnalisar.toFixed(2)} + explicação ${m.chamadasExplicar.toFixed(2)})`);
  L.push(`- Novas tentativas (429/5xx/timeout): ${m.novasTentativas}`);
  L.push(`- Erros do LLM: ${Object.keys(m.errosLlm).length ? Object.entries(m.errosLlm).map(([k, v]) => `${k}=${v}`).join(", ") : "nenhum"}`);
  L.push(`- Tempo por caso: média ${(m.msMedio / 1000).toFixed(1)} s, p50 ${(m.p50ms / 1000).toFixed(1)} s, p95 ${(m.p95ms / 1000).toFixed(1)} s (inclui OCR e espera do limitador)`);
  L.push(`- Tempo até recusar documento ilegível (pior caso): ${m.recusaIlegivelMs === null ? "—" : `${(m.recusaIlegivelMs / 1000).toFixed(1)} s`}`);
  L.push(`- Tokens por documento: ${m.tokensEntradaDoc.toFixed(0)} de entrada e ${m.tokensSaidaDoc.toFixed(0)} de saída`);
  L.push(
    `- Custo estimado por documento (plano pago): ${m.custoDoc === null ? "não estimado (preço não confirmado em config/pricing.json)" : `US$ ${m.custoDoc.toFixed(5)}${m.precosConsultadosEm ? ` (preços consultados em ${m.precosConsultadosEm})` : ""}`}`,
  );
  L.push(
    `- Projeção para ${VOLUME_MENSAL.toLocaleString("pt-BR")} documentos/mês: ${(m.chamadasPorDoc * VOLUME_MENSAL).toFixed(0)} chamadas${m.custoDoc === null ? "" : ` e US$ ${(m.custoDoc * VOLUME_MENSAL).toFixed(2)}`}`,
  );
  L.push("");
  L.push("## Casos");
  L.push("");
  L.push("| Caso | Esperado | Resultado | OCR | Campos certos | Campos errados |");
  L.push("|---|---|---|---|---|---|");
  for (const r of rs) {
    const cs = r.campos ? Object.entries(r.campos) : [];
    const certos = cs.filter(([, c]) => c.certo).length;
    const errados = cs.filter(([, c]) => !c.certo).map(([n, c]) => `${n}${c.status === "ok" ? "⚠" : ""}`);
    const ocr = `${r.ocr_metodo ?? "—"} ${r.ocr_confianca ?? ""}${r.ocr_variante && r.ocr_variante !== "padrao" ? ` (${r.ocr_variante})` : ""}`;
    L.push(`| ${r.id} — ${r.descricao} | ${r.tipo_esperado} | ${r.resultado}${r.classificacao ? ` (${r.classificacao})` : ""} | ${ocr} | ${r.campos ? `${certos}/${cs.length}` : "—"} | ${errados.join(", ") || "—"} |`);
  }
  L.push("");
  L.push("⚠ = errado sem alerta (status ok).");
  return L.join("\n");
}

/* --------------------------------- comparação ------------------------------ */
function comparar() {
  // B primeiro, depois todas as rodadas A (um arquivo por variante e modelo); ignora relatórios de um caso só
  const arquivos = readdirSync(DIR_RES)
    .filter((f) => /^relatorio-(B|A-.+).json$/.test(f) && !/-(na|np|outro)-d/.test(f))
    .sort((a, b) => (a === "relatorio-B.json" ? -1 : b === "relatorio-B.json" ? 1 : a.localeCompare(b)));
  const execs = arquivos
    .map((f) => path.join(DIR_RES, f))
    .map((f) => JSON.parse(readFileSync(f, "utf8")) as Omit<Execucao, "resultados"> & { resultados: ResultadoCaso[] });
  if (execs.length === 0) {
    console.error("Nenhum relatório encontrado. Rode `npm run eval` e `npm run eval:a` antes.");
    process.exit(2);
  }
  const ms = execs.map((e) => ({ e, m: metricas(e.resultados, gab.casos.length) }));
  const L: string[] = [];
  const cab = `| Métrica | ${ms.map(({ e }) => `${e.variante} (${e.llm})`).join(" | ")} |`;
  L.push("# Comparação A × B");
  L.push("");
  L.push("A = OCR local + Gemini. B = OCR local + regex/templates, sem Gemini. Mesmos casos, mesmo OCR, mesma redação e mesmas regras.");
  L.push("");
  L.push(cab);
  L.push(`|---|${ms.map(() => "---").join("|")}|`);
  const linha = (rotulo: string, f: (m: Metricas) => string) => L.push(`| ${rotulo} | ${ms.map(({ m }) => f(m)).join(" | ")} |`);
  linha("Casos concluídos", (m) => `${m.casos}/${m.total}`);
  linha("Excluídos por API indisponível", (m) => String(m.indisponiveis));
  for (const nome of NOMES_CAMPOS) linha(`Acurácia: ${nome}`, (m) => pct(m.porCampo[nome].certos, m.suportados));
  const somaCampo = (m: Metricas, k: "certos" | "silencioso" | "atencao") => NOMES_CAMPOS.reduce((a, n) => a + m.porCampo[n][k], 0);
  const somaCom = (m: Metricas) => NOMES_CAMPOS.reduce((a, n) => a + m.porCampo[n].comCampos, 0);
  linha("**Acurácia média (todos os campos)**", (m) => pct(somaCampo(m, "certos"), m.suportados * NOMES_CAMPOS.length));
  linha("**Erro silencioso (todos os campos)**", (m) => pct(somaCampo(m, "silencioso"), somaCom(m)));
  linha("Campos enviados para conferência", (m) => pct(somaCampo(m, "atencao"), somaCom(m)));
  linha("Recusa correta", (m) => pct(m.recusaCerta, m.recusaveis));
  linha("Recusa indevida", (m) => pct(m.falsaRecusa, m.suportados));
  linha("Tipo autuação × penalidade", (m) => pct(m.tipoCerto, m.suportados));
  linha("Inconsistências detectadas", (m) => pct(m.incDetectadas, m.incEsperadas));
  linha("Afirmações omitidas pelo verificador", (m) => `${m.omitidas} de ${m.aceitas + m.omitidas}`);
  linha("Chamadas ao LLM por documento", (m) => m.chamadasPorDoc.toFixed(2));
  linha("Erros do LLM", (m) => Object.entries(m.errosLlm).map(([k, v]) => `${k}=${v}`).join(", ") || "nenhum");
  linha("Tempo médio por caso", (m) => `${(m.msMedio / 1000).toFixed(1)} s`);
  linha("Latência p50 / p95", (m) => `${(m.p50ms / 1000).toFixed(1)} s / ${(m.p95ms / 1000).toFixed(1)} s`);
  linha("Recusa de ilegível (pior caso)", (m) => (m.recusaIlegivelMs === null ? "—" : `${(m.recusaIlegivelMs / 1000).toFixed(1)} s`));
  linha("Tokens por documento (entrada / saída)", (m) => `${m.tokensEntradaDoc.toFixed(0)} / ${m.tokensSaidaDoc.toFixed(0)}`);
  linha("Custo por documento (plano pago)", (m) => (m.custoDoc === null ? "não estimado" : `US$ ${m.custoDoc.toFixed(5)}`));
  linha(`Custo para ${VOLUME_MENSAL.toLocaleString("pt-BR")} docs/mês`, (m) => (m.custoDoc === null ? "não estimado" : `US$ ${(m.custoDoc * VOLUME_MENSAL).toFixed(2)}`));
  const out = L.join("\n");
  writeFileSync(path.join(DIR_RES, "comparacao.md"), out + "\n");
  console.log(out);
}

const principal = flag("comparar") ? Promise.resolve(comparar()) : rodar();
principal.catch((e) => {
  console.error("falha no eval:", e instanceof ErroLLM ? e.codigo : e instanceof Error ? e.message : "erro");
  process.exit(1);
});

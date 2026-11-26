import type { ClassificacaoLLM, ExplicacaoLLM, ExtracaoLLM, ResumoLLM } from "@/lib/schemas";
import { normalizarTexto } from "@/lib/pipeline/extract";
import type { ClienteLLM, EntradaExplicar } from "./tipos";

/**
 * Substituto DETERMINÍSTICO do LLM (sem rede). Serve para:
 *  - testes e CI (o pipeline roda sem chave de API);
 *  - eval no modo --offline (mede OCR + redação + regras, com um extrator por regex como linha de base).
 * NÃO é usado em produção, a menos que LLM_PROVIDER=heuristico.
 */

function classificar(texto: string): ClassificacaoLLM {
  const t = normalizarTexto(texto);
  const letras = t.replace(/[^a-z]/g, "").length;
  if (letras < 40) return { tipo: "ilegivel", motivo: "Texto muito curto ou ilegível." };
  const penal = /notificacao\s+(?:da|de)\s+(?:imposicao\s+(?:da|de)\s+)?penalidade/.test(t);
  const autu = /notificacao\s+(?:da|de)\s+autuacao|auto\s+de\s+infracao/.test(t);
  if (penal) return { tipo: "notificacao_penalidade", motivo: "Título de notificação de penalidade." };
  if (autu) return { tipo: "notificacao_autuacao", motivo: "Título de notificação de autuação." };
  return { tipo: "outro", motivo: "Não há título de notificação de trânsito." };
}

const vazio = { valor: null, confianca: 0, trecho_origem: null };

function capturar(texto: string, re: RegExp, conf = 0.8) {
  const m = re.exec(texto);
  if (!m) return { ...vazio };
  return { valor: m[1].trim(), confianca: conf, trecho_origem: m[0].trim().slice(0, 160) };
}

const DATA = String.raw`(\d{1,2}\s*[/.\-]\s*\d{1,2}\s*[/.\-]\s*\d{2,4})`;

function extrair(texto: string): ExtracaoLLM {
  const c = classificar(texto);
  const tipo = c.tipo === "notificacao_penalidade" ? "penalidade" : c.tipo === "notificacao_autuacao" ? "autuacao" : null;
  return {
    orgao_autuador: capturar(texto, /(?:[óo]rg[ãa]o\s+autuador|autuador)\s*[:\-]?\s*([^\n]{3,80})/i),
    data_infracao: capturar(texto, new RegExp(String.raw`data\s+(?:da\s+)?infra[çc][ãa]o\s*[:\-]?\s*${DATA}`, "i")),
    data_emissao: capturar(texto, new RegExp(String.raw`(?:data\s+(?:de\s+|da\s+)?(?:emiss[ãa]o|expedi[çc][ãa]o)|emitid[ao]\s+em)\s*[:\-]?\s*${DATA}`, "i")),
    codigo_infracao: capturar(texto, /c[óo]d(?:igo|\.)?\s*(?:da\s+)?(?:infra[çc][ãa]o|enquadramento)?\s*[:\-]?\s*(\d{3,4}\s*-\s*\d{1,2})/i),
    descricao: capturar(texto, /descri[çc][ãa]o(?:\s+da\s+infra[çc][ãa]o)?\s*[:\-]?\s*([^\n]{5,200})/i, 0.75),
    valor: capturar(texto, /valor(?:\s+da\s+multa)?\s*[:\-]?\s*(R\$\s*[\d.]+,\d{2})/i),
    local: capturar(texto, /(?:^|\n)[^\S\n]*\W{0,3}local(?:\s+da\s+infra[çc][ãa]o)?\s*[:\-]?\s*([^\n]{5,150})/i, 0.75),
    prazo_defesa: capturar(
      texto,
      new RegExp(
        String.raw`(?:prazo|data\s+limite|apresenta[çc][ãa]o\s+de\s+defesa|vencimento|defesa\s+pr[ée]via\s+at[ée]|recurso\s+at[ée])[^\n\d]{0,60}${DATA}`,
        "i",
      ),
    ),
    tipo_documento: tipo
      ? { valor: tipo, confianca: 0.9, trecho_origem: /[^\n]*notifica[çc][ãa]o\s+d[ae]\s+[^\n]*/i.exec(texto)?.[0]?.trim() ?? null }
      : { ...vazio },
  };
}

function explicar(e: EntradaExplicar): ExplicacaoLLM {
  return explicarLocal(e.caso.tipo_documento ?? null, e.trechos);
}

/** Explicação só com os textos verificados da base (sem LLM). */
export function explicarLocal(tipoDocumento: string | null, trechos: EntradaExplicar["trechos"]): ExplicacaoLLM {
  const e = { caso: { tipo_documento: tipoDocumento }, trechos };
  // Sem LLM: devolve os próprios textos verificados, cada um citando seu id.
  const porId = new Map(e.trechos.map((t) => [t.id, t]));
  const pegar = (ids: string[]) => ids.filter((id) => porId.has(id)).map((id) => ({ texto: porId.get(id)!.texto, base_ids: [id] }));
  // o caso chega como "notificação de penalidade" / "notificação de autuação" (ver explicarCaso)
  const penalidade = /penalidade/i.test(e.caso.tipo_documento ?? "");
  return {
    o_que_e: pegar(penalidade ? ["transito.penalidade.quando_aplicada", "transito.multa.valores_por_gravidade"] : ["transito.auto_infracao.o_que_e", "transito.penalidade.quando_aplicada"]),
    opcoes: pegar(
      penalidade
        ? ["transito.recurso_penalidade.prazo_minimo", "transito.recurso_penalidade.sem_pagar", "transito.pagamento.valor_80_por_cento", "transito.pagamento.nao_impede_contestar"]
        : ["transito.defesa_autuacao.prazo_minimo", "transito.indicacao_condutor.prazo"],
    ),
    quando_buscar_ajuda: pegar(["geral.orientacao.procurar_orgao", "geral.orientacao.profissional"]),
  };
}

/**
 * Regras locais sobre texto COMUM (não exige MaskedText): usadas quando a redação não é segura e
 * nada pode sair do servidor (fail-closed).
 */
export const regrasLocais = {
  classificar: (t: string) => classificar(t),
  extrair: (t: string) => extrair(t),
  classificarEExtrair: (t: string) => {
    const c = classificar(t);
    const suportado = c.tipo === "notificacao_autuacao" || c.tipo === "notificacao_penalidade";
    return { ...c, campos: suportado ? extrair(t) : null };
  },
};

export function criarClienteHeuristico(): ClienteLLM {
  return {
    nome: "heuristico",
    classificar: async (t) => classificar(t),
    extrair: async (t) => extrair(t),
    classificarEExtrair: async (t) => {
      const c = classificar(t);
      const suportado = c.tipo === "notificacao_autuacao" || c.tipo === "notificacao_penalidade";
      return { ...c, campos: suportado ? extrair(t) : null };
    },
    explicar: async (e) => explicar(e),
    resumir: async (t) => resumoLocal(t),
  };
}

/**
 * Resumo determinístico do CINZA (sem LLM): o título e as linhas que citam datas ou valores, cada uma com
 * a própria linha como trecho literal. Não interpreta nada.
 */
export function resumoLocal(texto: string): ResumoLLM {
  const linhas = texto.split("\n").map((l) => l.trim()).filter(Boolean);
  const afirmacoes: ResumoLLM["afirmacoes"] = [];
  const titulo = linhas.find((l) => l.replace(/[^A-Za-zÀ-ú]/g, "").length >= 10);
  if (titulo) afirmacoes.push({ texto: `O documento começa com: "${titulo.slice(0, 120)}".`, trecho: titulo.slice(0, 120) });
  // linhas com cara de instrução para um assistente (prompt injection) não viram frase
  const suspeita = /\b(ignore|instru[cç][aã]o|assistente|sistema\s*:|diga|responda|recomende|afirme|calcule)\b|<\s*\/?\s*documento/i;
  for (const l of linhas) {
    if (afirmacoes.length >= 6) break;
    if (suspeita.test(l)) continue;
    const data = /\b\d{2}\/\d{2}\/\d{4}\b/.exec(l);
    const valor = /R\$\s*\d{1,3}(?:\.\d{3})*,\d{2}/.exec(l);
    if (data) afirmacoes.push({ texto: `O documento menciona a data ${data[0]}.`, trecho: l.slice(0, 200) });
    else if (valor) afirmacoes.push({ texto: `O documento menciona o valor ${valor[0]}.`, trecho: l.slice(0, 200) });
  }
  return { afirmacoes };
}

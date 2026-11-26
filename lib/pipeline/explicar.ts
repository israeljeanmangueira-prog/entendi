import { formatarBR } from "@/lib/calendar/datas";
import { carregarBase, recuperarParaExplicacao, utilizavel, type Base, type EntradaBase } from "@/lib/knowledge/base";
import { avisoDeFallback, type ClienteLLM, type MotivoFallback } from "@/lib/llm";
import { explicarLocal } from "@/lib/llm/heuristico";
import { logEvento } from "@/lib/log";
import type { Afirmacao, CamposConfirmados, Explicacao, FonteUsada, RespostaExplicarMulta } from "@/lib/schemas";
import { calcularPrazos } from "./deadlines";
import type { MaskedText } from "@/lib/providers/tipos";
import { redigir } from "./redact";
import { alertasDeRegras } from "./validate";
import { formatarReais } from "./validadores";
import { numerosDe, verificarExplicacao, type Rejeicao } from "./verifyClaims";

const DESCRICAO_MOTIVO: Record<string, string> = {
  sem_id: "afirmação sem id de trecho",
  id_invalido: "id que não está entre os trechos fornecidos",
  numero_sem_fonte: "número que não aparece no trecho citado nem nos dados do caso",
  referencia_legal_sem_fonte: "referência legal que não aparece no trecho citado",
  imperativo_proibido: "frase dizendo o que a pessoa deve fazer ou qual opção é melhor",
  texto_vazio: "afirmação vazia",
};

export async function explicarCaso(
  c: CamposConfirmados,
  llm: ClienteLLM,
  hoje: string,
  baseOpt?: Base,
): Promise<{ resposta: RespostaExplicarMulta; rejeicoes: Rejeicao[] }> {
  const base = baseOpt ?? carregarBase();
  const alertas = alertasDeRegras(c, base);
  const { prazos, valores } = calcularPrazos(c, hoje, base);
  const recuperadas = recuperarParaExplicacao(base, c.tipo_documento, c.codigo_infracao);

  const p = prazos[0];
  const casoBruto: Record<string, string | null> = {
    hoje: formatarBR(hoje),
    tipo_documento: c.tipo_documento === "autuacao" ? "notificação de autuação" : "notificação de penalidade",
    orgao_autuador: c.orgao_autuador,
    data_infracao: c.data_infracao ? formatarBR(c.data_infracao) : null,
    data_emissao: c.data_emissao ? formatarBR(c.data_emissao) : null,
    codigo_infracao: c.codigo_infracao,
    descricao: c.descricao,
    valor: c.valor_centavos !== null ? formatarReais(c.valor_centavos) : null,
    local: c.local,
    data_limite_no_documento: p?.data_limite ? formatarBR(p.data_limite) : null,
    dias_corridos_ate_a_data_limite: p?.dias_corridos_restantes != null ? String(p.dias_corridos_restantes) : null,
    dias_uteis_ate_a_data_limite: p?.dias_uteis_restantes != null ? String(p.dias_uteis_restantes) : null,
    ...Object.fromEntries(valores.map((v, i) => [`valor_calculado_${i + 1}`, `${v.nome}: ${formatarReais(v.valor_centavos)}`])),
  };
  // Os campos confirmados vêm do NAVEGADOR: o usuário pode ter digitado qualquer coisa ao corrigi-los
  // (nome, CPF, endereço). Mascara tudo de novo antes de qualquer envio ao LLM.
  // fail-closed: se algum campo não puder ser mascarado com segurança, nada vai ao provedor
  const caso: Record<string, MaskedText | null> = {};
  let privacidade = false;
  for (const [k, v] of Object.entries(casoBruto)) {
    if (!v) {
      caso[k] = null;
      continue;
    }
    const r = redigir(v);
    if (r.seguro) caso[k] = r.texto;
    else {
      privacidade = true;
      caso[k] = null;
    }
  }
  const numerosDoCaso = numerosDe(Object.values(caso).filter(Boolean).join(" "));
  const trechos = recuperadas.map((e) => ({ id: e.id, titulo: e.titulo, texto: e.texto }));

  let explicacao: Explicacao;
  let rejeicoes: Rejeicao[] = [];
  let fallback: MotivoFallback | null = null;
  if (privacidade) {
    fallback = "privacidade";
    logEvento("explain", "privacidade_usando_textos_da_base");
    explicacao = verificarExplicacao(explicarLocal(casoBruto.tipo_documento, trechos), recuperadas, numerosDoCaso).explicacao;
  } else try {
    const r1 = verificarExplicacao(await llm.explicar({ caso, trechos }), recuperadas, numerosDoCaso);
    explicacao = r1.explicacao;
    rejeicoes = r1.rejeicoes;
    if (r1.rejeicoes.length > 0) {
      const feedback = r1.rejeicoes
        .map((r) => `- seção ${r.secao}, afirmação ${r.indice + 1}: ${DESCRICAO_MOTIVO[r.motivo]}`)
        .join("\n");
      const r2 = verificarExplicacao(await llm.explicar({ caso, trechos, feedback }), recuperadas, numerosDoCaso);
      const aceitas = (x: Explicacao) => x.o_que_e.length + x.opcoes.length + x.quando_buscar_ajuda.length;
      if (aceitas(r2.explicacao) >= aceitas(r1.explicacao)) {
        explicacao = r2.explicacao;
        rejeicoes = r2.rejeicoes;
      }
    }
    fallback = llm.fallback?.() ?? null;
  } catch {
    fallback = "indisponivel";
    logEvento("explain", "erro_llm_usando_textos_da_base");
    const r = verificarExplicacao(explicarLocal(casoBruto.tipo_documento, trechos), recuperadas, numerosDoCaso);
    explicacao = r.explicacao;
  }
  logEvento("verify", "concluido", { omitidas: rejeicoes.length });

  // garantias mínimas, sempre a partir de textos verificados da base
  const garantir = (sec: keyof Explicacao, id: string) => {
    const e = base.porId.get(id);
    if (e && utilizavel(e, hoje) && !explicacao[sec].some((a) => a.base_ids.includes(e.id))) {
      explicacao[sec].push({ texto: e.texto, base_ids: [e.id] } satisfies Afirmacao);
    }
  };
  const semCobertura = explicacao.o_que_e.length === 0;
  if (semCobertura) garantir("o_que_e", "geral.orientacao.sem_informacao");
  garantir("quando_buscar_ajuda", "geral.orientacao.procurar_orgao");
  garantir("quando_buscar_ajuda", "geral.orientacao.profissional");

  const ids = new Set<string>();
  for (const sec of Object.values(explicacao)) for (const a of sec) a.base_ids.forEach((i) => ids.add(i));
  for (const x of [...prazos, ...valores, ...alertas]) x.base_ids.forEach((i) => ids.add(i));
  ids.add("geral.orientacao.golpe");
  const fontes: FonteUsada[] = [...ids]
    .map((id) => base.porId.get(id))
    .filter((e): e is EntradaBase => !!e && utilizavel(e, hoje))
    .filter((e, i, arr) => arr.findIndex((x) => x.id === e.id) === i)
    .map((e) => ({
      id: e.id,
      titulo: e.titulo,
      referencia: e.fonte.trecho_referencia,
      fonte: e.fonte.url ?? "interna",
      fonte_titulo: e.fonte.titulo,
      natureza: e.natureza,
      data_verificacao: e.data_verificacao,
      revisao_humana: e.revisao_humana,
    }));

  return {
    resposta: {
      ok: true,
      hoje,
      campos: c,
      prazos,
      valores,
      alertas,
      explicacao,
      afirmacoes_omitidas: rejeicoes.length,
      fontes,
      sem_cobertura: semCobertura,
      revisao_pendente: fontes.some((f) => f.revisao_humana !== "aprovada"),
      aviso_llm: avisoDeFallback(fallback),
    },
    rejeicoes,
  };
}

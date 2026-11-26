import { config } from "@/lib/config";
import { carregarBase, type Base } from "@/lib/knowledge/base";
import { logEvento } from "@/lib/log";
import { fontesDe } from "@/lib/plugins/documento";
import { pluginsHabilitados } from "@/lib/plugins/registro";
import { DESCRICAO_RISCO } from "@/lib/plugins/tipos";
import type { ConfirmacaoDocumento, ResultadoDocumento } from "@/lib/schemas";
import { paraAchado } from "./analisar";

/** Descrições de tipo conhecidas (o cliente manda só o id do tipo). */
const DESCRICAO_TIPO: Record<string, string> = {
  boleto: "Boleto bancário",
  guia: "Guia ou conta com código de arrecadação",
};

/**
 * Explicação de plugin de documento a partir dos campos CONFIRMADOS. Nos plugins VERDES é toda
 * determinística: achados e cálculos refeitos em código a partir da linha confirmada; textos da base.
 */
export function explicarDocumento(c: ConfirmacaoDocumento, hoje: string, baseOpt?: Base): ResultadoDocumento | null {
  const plugin = pluginsHabilitados(config()).find((p) => p.id === c.plugin);
  if (!plugin?.explicarDocumento) return null;
  const base = baseOpt ?? carregarBase();
  const { campos, achados, afirmacoes } = plugin.explicarDocumento(c.tipo, c.campos, { hoje, base });
  const ids = afirmacoes.filter((a) => a.tipo === "base").map((a) => a.ref);
  const fontes = fontesDe(base, ids);
  logEvento("explain", `documento_${plugin.id}`, { achados: achados.length, afirmacoes: afirmacoes.length });
  return {
    ok: true,
    fluxo: "documento",
    plugin: plugin.id,
    risco: plugin.risk,
    selo: DESCRICAO_RISCO[plugin.risk],
    hoje,
    tipo: c.tipo,
    descricao_tipo: DESCRICAO_TIPO[c.tipo] ?? (c.tipo.startsWith("guia_") ? "Guia de arrecadação" : plugin.name),
    campos,
    achados: achados.map(paraAchado),
    afirmacoes,
    afirmacoes_omitidas: 0,
    fontes,
    revisao_pendente: fontes.some((f) => f.revisao_humana !== "aprovada"),
    tem_pix: false,
    aviso_llm: null,
  };
}

/**
 * Migração ÚNICA da base (schema antigo -> schema da seção 8). Uso: node scripts/migrar-base.mjs
 * Lê knowledge/multas.yaml e knowledge/geral.yaml e grava knowledge/transito/multas.yaml e
 * knowledge/geral/geral.yaml. Não inventa nada: só reorganiza campos existentes.
 */
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";

const IDS = {
  "ctb-280-auto-infracao": "transito.auto_infracao.o_que_e",
  "ctb-282-penalidade-depois-da-defesa": "transito.penalidade.quando_aplicada",
  "ctb-281a-defesa-previa-prazo-minimo": "transito.defesa_autuacao.prazo_minimo",
  "ctb-281-expedicao-30-dias": "transito.autuacao.prazo_expedicao",
  "ctb-257-indicacao-condutor": "transito.indicacao_condutor.prazo",
  "ctb-258-valores": "transito.multa.valores_por_gravidade",
  "ctb-259-pontos": "transito.multa.pontos_por_gravidade",
  "ctb-282-recurso-prazo-minimo": "transito.recurso_penalidade.prazo_minimo",
  "ctb-282-vencimento-igual-recurso": "transito.recurso_penalidade.vencimento_igual_prazo",
  "ctb-284-pagamento-80": "transito.pagamento.valor_80_por_cento",
  "ctb-284-pagar-nao-impede-contestar": "transito.pagamento.nao_impede_contestar",
  "ctb-285-recurso-efeito-suspensivo": "transito.recurso_penalidade.efeito_suspensivo",
  "ctb-286-recurso-sem-pagar": "transito.recurso_penalidade.sem_pagar",
  "ctb-288-segunda-instancia": "transito.recurso_penalidade.segunda_instancia",
  "contran-918-prazos-processo": "transito.processo.prazos_contran",
  "prazo-prorrogacao-dia-util": "transito.prazos.prorrogacao_dia_util",
  "contagem-dias-corridos-ou-uteis": "transito.prazos.contagem_dias",
  "ctb-284-sne-60": "transito.pagamento.desconto_sne",
  "tabela-codigos-enquadramento": "transito.infracoes.tabela_codigos",
  "multiplicadores-multa": "transito.multa.multiplicadores",
  "desconto-na-fase-de-autuacao": "transito.pagamento.desconto_na_autuacao",
  "lei-662-feriados-nacionais": "geral.feriados.nacionais_fixos",
  "lei-6802-12-outubro": "geral.feriados.doze_de_outubro",
  "lei-14759-20-novembro": "geral.feriados.vinte_de_novembro",
  "lei-9093-sexta-da-paixao": "geral.feriados.sexta_da_paixao",
  "orient-procurar-orgao": "geral.orientacao.procurar_orgao",
  "orient-profissional": "geral.orientacao.profissional",
  "orient-golpe": "geral.orientacao.golpe",
  "orient-sem-informacao": "geral.orientacao.sem_informacao",
};

const TITULOS_FONTE = [
  [/l9503/, "Código de Trânsito Brasileiro (Lei 9.503/1997), texto compilado — Planalto"],
  [/l0662/, "Lei 662/1949 — Planalto"],
  [/l6802/, "Lei 6.802/1980 — Planalto"],
  [/l14759/, "Lei 14.759/2023 — Planalto"],
  [/l9093/, "Lei 9.093/1995 — Planalto"],
  [/contran|transportes/, "Resoluções do CONTRAN — gov.br"],
];

function converter(e, dominio) {
  const novoId = IDS[e.id];
  if (!novoId) throw new Error("sem mapeamento: " + e.id);
  const url = /^https:\/\//.test(e.fonte) ? e.fonte : null;
  const tituloFonte = url ? (TITULOS_FONTE.find(([re]) => re.test(url)) || [null, "Fonte oficial"])[1] : e.natureza === "orientacao" ? "Texto do Entendi (orientação, não jurídica)" : null;
  const s = {
    id: novoId,
    id_antigo: e.id,
    dominio,
    topico: novoId.split(".")[1],
    natureza: e.natureza,
    uso: e.uso,
    titulo: e.titulo,
    texto: e.texto,
    condicoes: { tipo_documento: e.aplica_a.tipo_documento, codigos_infracao: e.aplica_a.codigos_infracao || [] },
    fonte: { titulo: tituloFonte, url, trecho_referencia: e.referencia || null, citacao: e.texto_fonte || null },
    data_verificacao: e.data_verificacao instanceof Date ? e.data_verificacao.toISOString().slice(0, 10) : e.data_verificacao || null,
    vigencia_inicio: null,
    vigencia_fim: null,
    status: e.status === "verificado" ? "verificado_fonte" : "a_verificar",
    revisao_humana: e.revisao_humana,
    revisado_por: null,
    data_revisao: null,
  };
  if (e.dados) s.dados = e.dados;
  const rebaixado = ["ctb-281-expedicao-30-dias", "ctb-288-segunda-instancia"].includes(e.id)
    ? "Rebaixado de verificado para a_verificar em 2026-11-25 (auditoria): dúvida sobre a contagem do prazo. "
    : "";
  s.notas = (rebaixado + (e.todo || "")).trim();
  return s;
}

const CABECALHO = {
  transito: `# Base curada: trânsito (multas) — schema da seção 8 (migrado em 2026-11-26 de knowledge/multas.yaml)
#
# REGRAS
# - status "verificado_fonte": a citação em fonte.citacao foi conferida contra fonte.url na data_verificacao.
#   Só essas entradas (e não "reprovadas", e dentro da vigência) chegam ao usuário ou ao cálculo.
# - status "a_verificar": NÃO é usada pelo app. É lista de trabalho; ver docs/pacote_revisao.md.
# - revisao_humana: "pendente" até um advogado/despachante revisar o texto; "reprovada" bloqueia a entrada.
#   Promover para "aprovada" é decisão humana (preencha revisado_por e data_revisao).
# - texto: linguagem simples; não pode dizer nada além de fonte.citacao.
# - vigencia_inicio: null = não confirmado na fonte nesta migração (não preencher de memória).
#
# Verificação de 2026-11-13: leitura automatizada da página do Planalto. A ferramenta devolveu trechos curtos
# (até ~125 caracteres) com acentuação reconstituída; trechos omitidos estão marcados com [...]. Por isso TODA
# entrada está com revisao_humana: pendente.
`,
  geral: `# Base curada: geral (feriados e orientações do app) — schema da seção 8 (migrado em 2026-11-26)
# Orientações (natureza: orientacao) são textos do próprio Entendi, não conteúdo jurídico: fonte.url é null.
`,
};

const raiz = path.join(process.cwd(), "knowledge");
for (const [origem, dominio, destino] of [
  ["multas.yaml", "transito", "transito/multas.yaml"],
  ["geral.yaml", "geral", "geral/geral.yaml"],
]) {
  const lista = YAML.parse(fs.readFileSync(path.join(raiz, origem), "utf8"));
  const novos = lista.map((e) => converter(e, dominio));
  fs.mkdirSync(path.dirname(path.join(raiz, destino)), { recursive: true });
  const doc = new YAML.Document(novos);
  fs.writeFileSync(path.join(raiz, destino), CABECALHO[dominio] + "\n" + YAML.stringify(novos, { lineWidth: 110, defaultStringType: "PLAIN" }).replace(/^- id:/gm, "\n- id:").trimStart());
  void doc;
  console.log(`${origem} -> ${destino}: ${novos.length} entradas`);
}

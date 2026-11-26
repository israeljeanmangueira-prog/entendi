import { z } from "zod";
import { diferencaDias, formatarBR, nomeDiaSemana } from "@/lib/calendar/datas";
import { classificarDia, contarDiasUteis, type RegrasFeriados } from "@/lib/calendar/feriados";
import { dadosVerificados, entradaVerificada, regrasFeriadosDaBase, type Base } from "@/lib/knowledge/base";
import type { CamposConfirmados, Prazo, ValorCalculado } from "@/lib/schemas";
import { formatarReais } from "./validadores";

/**
 * deadlines: cálculo 100% em código. O LLM nunca participa.
 * Fonte principal: a data impressa no documento (confirmada pelo usuário).
 * Regras da base só entram se a entrada estiver "verificado".
 */

export interface ResultadoPrazos {
  prazos: Prazo[];
  valores: ValorCalculado[];
}

const AVISO_FERIADOS_LOCAIS = "Feriados estaduais e municipais não estão incluídos na contagem.";

function prazoDeData(nome: string, data: string, hoje: string, regras: RegrasFeriados, idsCalendario: string[], idsExtras: string[]): Prazo {
  const corridos = diferencaDias(hoje, data);
  const uteis = contarDiasUteis(hoje, data, regras);
  const tipoDia = classificarDia(data, regras);
  const dia = nomeDiaSemana(data);
  const avisos: string[] = [];

  if (corridos < 0) avisos.push(`Esta data já passou (há ${-corridos} dias). Procure o órgão autuador para saber como fica o seu caso.`);
  else if (corridos === 0) avisos.push("Esta data é hoje.");

  if (tipoDia === "fim_de_semana" || tipoDia === "feriado_nacional") {
    const oque = tipoDia === "feriado_nacional" ? "um feriado nacional" : `um ${dia}`;
    avisos.push(
      `Esta data cai em ${oque}. Não tenho informação verificada sobre se o prazo passa para o próximo dia útil. Confirme com o órgão autuador e, se puder, não deixe para o último dia.`,
    );
  } else if (tipoDia === "provavel_feriado") {
    avisos.push("Esta data cai na Sexta-feira da Paixão, que costuma ser feriado municipal. Confirme com o órgão autuador.");
  }
  avisos.push(AVISO_FERIADOS_LOCAIS);

  const formula =
    `Data no documento: ${formatarBR(data)} (${dia}). Hoje: ${formatarBR(hoje)}. ` +
    `Dias corridos: ${formatarBR(data)} − ${formatarBR(hoje)} = ${corridos}. ` +
    `Dias úteis (segunda a sexta, sem feriados nacionais), sem contar hoje: ${uteis}.`;

  return {
    nome,
    data_limite: data,
    dias_corridos_restantes: corridos,
    dias_uteis_restantes: uteis,
    dia_semana: dia,
    avisos,
    formula,
    origem: "documento",
    base_ids: [...idsExtras, ...idsCalendario],
  };
}

export function calcularPrazos(c: CamposConfirmados, hoje: string, base: Base): ResultadoPrazos {
  const { regras, base_ids: idsCal } = regrasFeriadosDaBase(base);
  const prazos: Prazo[] = [];
  const valores: ValorCalculado[] = [];

  const nome =
    c.tipo_documento === "autuacao"
      ? "Data limite informada no documento (defesa prévia e/ou indicação do condutor, conforme o documento)"
      : "Data limite informada no documento (recurso e vencimento da multa)";

  const extras: string[] = [];
  if (c.tipo_documento === "penalidade" && entradaVerificada(base, "transito.recurso_penalidade.vencimento_igual_prazo")) {
    extras.push("transito.recurso_penalidade.vencimento_igual_prazo");
  }

  if (c.prazo_defesa) {
    prazos.push(prazoDeData(nome, c.prazo_defesa, hoje, regras, idsCal, extras));
  } else {
    prazos.push({
      nome,
      data_limite: null,
      dias_corridos_restantes: null,
      dias_uteis_restantes: null,
      dia_semana: null,
      avisos: [
        "O documento não informa a data limite, ou ela não foi confirmada. Não tenho informação verificada para calcular essa data. Procure o órgão autuador.",
      ],
      formula: "Sem data no documento: nenhum cálculo feito.",
      origem: "documento",
      base_ids: ["geral.orientacao.procurar_orgao"],
    });
  }

  // Pagamento por 80% até o vencimento (só notificação de penalidade, art. 284 verificado)
  const p80 = dadosVerificados(base, "transito.pagamento.valor_80_por_cento", z.object({ percentual_pagamento: z.number() }));
  if (p80 && c.tipo_documento === "penalidade" && c.valor_centavos !== null) {
    const v = Math.round((c.valor_centavos * p80.percentual_pagamento) / 100);
    valores.push({
      nome: `Valor para pagamento até o vencimento (${p80.percentual_pagamento}%)`,
      valor_centavos: v,
      formula: `${formatarReais(c.valor_centavos)} × ${p80.percentual_pagamento}% = ${formatarReais(v)} (arredondado ao centavo)`,
      base_ids: ["transito.pagamento.valor_80_por_cento"],
    });
  }

  return { prazos, valores };
}

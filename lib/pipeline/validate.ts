import { z } from "zod";
import { diferencaDias, formatarBR } from "@/lib/calendar/datas";
import { dadosVerificados, type Base } from "@/lib/knowledge/base";
import type { Alerta, CamposConfirmados, CamposNormalizados, NomeCampo } from "@/lib/schemas";
import { codigoInfracaoFormatoValido, formatarReais } from "./validadores";

/**
 * validate: regras DETERMINÍSTICAS.
 *  - validarCampos: coerência entre datas, formato do código, campos ausentes -> status para confirmação.
 *  - alertasDeRegras: pontos de atenção derivados SÓ de entradas verificadas da base.
 */

function marcar(c: CamposNormalizados, nome: NomeCampo, motivo: string) {
  c[nome].status = "inconsistente";
  if (!c[nome].motivos.includes(motivo)) c[nome].motivos.push(motivo);
}

export function validarCampos(entrada: CamposNormalizados, hoje: string): CamposNormalizados {
  const c: CamposNormalizados = structuredClone(entrada);
  const di = c.data_infracao.valor;
  const de = c.data_emissao.valor;
  const dp = c.prazo_defesa.valor;

  if (di && diferencaDias(hoje, di) > 0) marcar(c, "data_infracao", "A data da infração está no futuro.");
  if (de && diferencaDias(hoje, de) > 0) marcar(c, "data_emissao", "A data de emissão está no futuro.");
  if (di && de && diferencaDias(di, de) < 0) {
    marcar(c, "data_infracao", "A data da infração é depois da data de emissão.");
    marcar(c, "data_emissao", "A data de emissão é antes da data da infração.");
  }
  if (dp && de && diferencaDias(de, dp) < 0) marcar(c, "prazo_defesa", "O prazo termina antes da data de emissão.");
  if (dp && di && diferencaDias(di, dp) < 0) marcar(c, "prazo_defesa", "O prazo termina antes da data da infração.");
  if (di && diferencaDias(di, hoje) > 365 * 6) marcar(c, "data_infracao", "A data da infração parece antiga demais. Confira.");

  const cod = c.codigo_infracao.valor;
  if (cod && !codigoInfracaoFormatoValido(cod)) marcar(c, "codigo_infracao", "O código não tem o formato esperado (ex.: 501-00).");

  const v = c.valor.valor;
  if (v && (Number(v) < 100 || Number(v) > 10_000_000)) marcar(c, "valor", "O valor parece fora do normal. Confira.");

  return c;
}

const ValoresSchema = z.object({
  valores_centavos: z.object({ gravissima: z.number(), grave: z.number(), media: z.number(), leve: z.number() }),
});
const DiasMin = z.object({ dias_minimos: z.number() });
const DiasMax = z.object({ dias_maximos: z.number() });

const NOMES_GRAVIDADE: Record<string, string> = {
  gravissima: "gravíssima",
  grave: "grave",
  media: "média",
  leve: "leve",
};

export function alertasDeRegras(c: CamposConfirmados, base: Base): Alerta[] {
  const alertas: Alerta[] = [];

  // Valor x valores básicos da lei (art. 258)
  const tabela = dadosVerificados(base, "transito.multa.valores_por_gravidade", ValoresSchema);
  if (tabela && c.valor_centavos !== null) {
    const achou = Object.entries(tabela.valores_centavos).find(([, cent]) => cent === c.valor_centavos);
    if (achou) {
      alertas.push({
        codigo: "valor_corresponde_gravidade",
        mensagem: `O valor de ${formatarReais(c.valor_centavos)} é o valor que a lei define para infração de natureza ${NOMES_GRAVIDADE[achou[0]]}.`,
        base_ids: ["transito.multa.valores_por_gravidade"],
      });
    } else {
      alertas.push({
        codigo: "valor_fora_da_tabela_basica",
        mensagem: `O valor de ${formatarReais(c.valor_centavos)} não é um dos quatro valores básicos da lei. Algumas infrações têm valor diferente; não tenho informação verificada sobre este caso. Confira com o órgão autuador.`,
        base_ids: ["transito.multa.valores_por_gravidade"],
      });
    }
  }

  if (c.tipo_documento === "autuacao") {
    // Prazo de defesa impresso x mínimo legal (art. 281-A). Checagem de um lado só:
    // se o prazo é menor que 30 dias CORRIDOS, é menor em qualquer forma de contagem.
    const min = dadosVerificados(base, "transito.defesa_autuacao.prazo_minimo", DiasMin);
    if (min && c.data_emissao && c.prazo_defesa) {
      const d = diferencaDias(c.data_emissao, c.prazo_defesa);
      if (d < min.dias_minimos) {
        alertas.push({
          codigo: "prazo_defesa_menor_que_minimo",
          mensagem: `Entre a data de emissão (${formatarBR(c.data_emissao)}) e o prazo informado (${formatarBR(c.prazo_defesa)}) há ${d} dias. A lei diz que o prazo da defesa prévia não pode ser menor que ${min.dias_minimos} dias, contados da expedição da notificação. A data de emissão pode não ser a data de expedição. Vale confirmar com o órgão autuador ou com um profissional.`,
          base_ids: ["transito.defesa_autuacao.prazo_minimo", "geral.orientacao.profissional"],
        });
      }
    }
    // Expedição (art. 281, §1º, II). Só um ponto de atenção, nunca uma conclusão.
    const max = dadosVerificados(base, "transito.autuacao.prazo_expedicao", DiasMax);
    if (max && c.data_infracao && c.data_emissao) {
      const d = diferencaDias(c.data_infracao, c.data_emissao);
      if (d > max.dias_maximos) {
        alertas.push({
          codigo: "emissao_distante_da_infracao",
          mensagem: `A data de emissão é ${d} dias depois da data da infração. A lei fala em prazo máximo de ${max.dias_maximos} dias para a notificação da autuação ser expedida. Como esse prazo se aplica ao seu caso é uma questão para um advogado ou despachante.`,
          base_ids: ["transito.autuacao.prazo_expedicao", "geral.orientacao.profissional"],
        });
      }
    }
  }
  return alertas;
}

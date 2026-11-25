import { brParaIso, dataValida } from "@/lib/calendar/datas";
import {
  NOMES_CAMPOS,
  type CampoNormalizado,
  type CamposNormalizados,
  type ExtracaoLLM,
  type NomeCampo,
} from "@/lib/schemas";
import { valorParaCentavos } from "./validadores";

/** Abaixo disso o campo vai para confirmação destacada. */
export const LIMIAR_CONFIANCA = 0.7;

export function normalizarTexto(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** O trecho citado pelo LLM existe mesmo no texto (mascarado) enviado? Defesa contra alucinação. */
export function trechoExiste(trecho: string, texto: string): boolean {
  const t = normalizarTexto(trecho);
  if (t.length < 3) return false;
  const alvo = normalizarTexto(texto);
  if (alvo.includes(t)) return true;
  // tolera pequenas diferenças de OCR: 90% das palavras do trecho presentes em sequência aproximada
  const palavras = t.split(" ").filter((p) => p.length > 2);
  if (palavras.length === 0) return false;
  const achadas = palavras.filter((p) => alvo.includes(p)).length;
  return achadas / palavras.length >= 0.9;
}

function normalizarValor(nome: NomeCampo, original: string): { valor: string | null; motivo?: string } {
  const o = original.trim();
  switch (nome) {
    case "data_infracao":
    case "data_emissao":
    case "prazo_defesa": {
      if (/^\d{4}-\d{2}-\d{2}$/.test(o) && dataValida(o)) return { valor: o };
      const iso = brParaIso(o);
      return iso ? { valor: iso } : { valor: null, motivo: "Não consegui entender esta data." };
    }
    case "valor": {
      const c = valorParaCentavos(o);
      return c !== null && c > 0 ? { valor: String(c) } : { valor: null, motivo: "Não consegui entender este valor." };
    }
    case "codigo_infracao":
      return { valor: o.replace(/\s+/g, "") };
    default:
      return { valor: o.replace(/\s+/g, " ") };
  }
}

export function normalizarExtracao(ex: ExtracaoLLM, textoMascarado: string): CamposNormalizados {
  const out = {} as CamposNormalizados;
  for (const nome of NOMES_CAMPOS) {
    const bruto = ex[nome];
    const motivos: string[] = [];
    let conf = Math.max(0, Math.min(1, Number.isFinite(bruto.confianca) ? bruto.confianca : 0));
    const original = bruto.valor === null ? null : String(bruto.valor).trim() || null;

    if (original === null) {
      out[nome] = { valor: null, original: null, confianca: 0, trecho_origem: null, status: "ausente", motivos: ["Não encontrado no documento."] };
      continue;
    }

    if (!bruto.trecho_origem || !trechoExiste(bruto.trecho_origem, textoMascarado)) {
      conf = Math.min(conf, 0.3);
      motivos.push("Não achei este dado no texto lido do documento. Confira.");
    } else if (nome !== "tipo_documento" && !trechoExiste(original, textoMascarado) && !trechoExiste(original, bruto.trecho_origem)) {
      conf = Math.min(conf, 0.5);
      motivos.push("O valor lido não aparece exatamente no documento. Confira.");
    }

    let valor: string | null;
    if (nome === "tipo_documento") {
      valor = original;
    } else {
      const n = normalizarValor(nome, original);
      valor = n.valor;
      if (n.motivo) motivos.push(n.motivo);
    }

    let status: CampoNormalizado["status"] = "ok";
    if (valor === null) status = "inconsistente";
    else if (conf < LIMIAR_CONFIANCA) status = "baixa_confianca";

    out[nome] = { valor, original, confianca: conf, trecho_origem: bruto.trecho_origem, status, motivos };
  }
  return out;
}

/** Linha de OCR abaixo disso: o campo que veio dela vai para conferência. */
export const CONFIANCA_OCR_LINHA_MINIMA = 0.85;
/** Documento (média) abaixo disso: TODOS os campos vão para conferência (foto ruim engana até com confiança alta na linha). */
export const CONFIANCA_OCR_DOCUMENTO_MINIMA = 0.8;

/**
 * Rebaixa campos cujo trecho de origem veio de texto mal lido pelo OCR.
 * Sem isso, um erro de OCR ("peixar" no lugar de "Deixar") passa como "ok" e o usuário não é alertado.
 * `linhasMascaradas[i]` corresponde a `confiancasLinhas[i]` (a redação preserva as quebras de linha).
 */
export function rebaixarPorQualidadeOCR(
  campos: CamposNormalizados,
  ocr: { confianca: number; linhasMascaradas: string[]; confiancasLinhas: number[] },
): CamposNormalizados {
  const alinhado = ocr.linhasMascaradas.length === ocr.confiancasLinhas.length;
  const linhas = ocr.linhasMascaradas.map((l) => normalizarTexto(l));
  for (const nome of Object.keys(campos) as (keyof CamposNormalizados)[]) {
    const c = campos[nome];
    if (c.status !== "ok" || nome === "tipo_documento") continue;
    if (ocr.confianca < CONFIANCA_OCR_DOCUMENTO_MINIMA) {
      c.status = "baixa_confianca";
      c.motivos.push("A foto não está nítida. Confira este dado no papel.");
      continue;
    }
    if (!alinhado || !c.trecho_origem) continue;
    const t = normalizarTexto(c.trecho_origem);
    let min = 1;
    linhas.forEach((l, i) => {
      if (l.length >= 3 && (l.includes(t) || t.includes(l))) min = Math.min(min, ocr.confiancasLinhas[i]);
    });
    if (min < CONFIANCA_OCR_LINHA_MINIMA) {
      c.status = "baixa_confianca";
      c.motivos.push("Esta parte do documento ficou difícil de ler. Confira no papel.");
    }
  }
  return campos;
}

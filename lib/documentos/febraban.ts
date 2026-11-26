/**
 * Validação de boleto de cobrança e de documento de arrecadação (código de barras e linha digitável).
 * Tudo é cálculo em código: o LLM nunca participa daqui.
 *
 * Fontes consultadas em 2026-11-26 (texto e exemplos conferidos nos testes):
 *  - BCB, Carta-Circular nº 2.926, de 24/07/2000: leiaute do código de barras do bloqueto de cobrança,
 *    linha digitável em 5 campos, DV geral (módulo 11, "utilizando o digito 1 para os restos 0, 10 ou 1")
 *    e "0000" no fator = código de barras sem fator de vencimento.
 *    https://www.bcb.gov.br/pre/normativos/c_circ/2000/pdf/c_circ_2926_v1_O.pdf
 *  - Santander, "Código de Barras - Cobrança", v36 (abril/2025): fator = dias desde 07/10/1997 e
 *    "A partir de 22/02/2025, o fator de vencimento retornará para '1000'"; exemplo completo.
 *    https://cms.santander.com.br/sites/WPS/documentos/arq-cobranca-barras-port-jul22/25-05-06_134319_codigo-de+barras-santander-abril-2025-v36-ptbr.pdf
 *  - FEBRABAN, "Layout Padrão de Arrecadação/Recebimento com Utilização do Código de Barras", versão 08
 *    (vigência a partir de 01/06/2026): segmentos, identificador de valor (6/7 = módulo 10; 8/9 = módulo 11),
 *    DV geral sobre 43 posições, representação numérica em 4 campos de 11 + DV, data AAAAMMDD opcional
 *    nas 8 primeiras posições do campo livre.
 *    https://cmsarquivos.febraban.org.br/Arquivos/documentos/PDF/Layout%20-%20C%C3%B3digo%20de%20Barras%20-%20Vers%C3%A3o%208%20-%2011_05_2026.pdf
 */
import { dataValida, diferencaDias, somarDias } from "@/lib/calendar/datas";

const soDigitos = (s: string) => s.replace(/\D/g, "");
const digitos = (s: string) => [...s].map(Number);

/** Módulo 10 (BCB/FEBRABAN): pesos 2,1,2,1… da direita para a esquerda, somando os ALGARISMOS dos produtos. */
export function modulo10(numero: string): number {
  let soma = 0;
  let peso = 2;
  for (const d of digitos(numero).reverse()) {
    const p = d * peso;
    soma += p > 9 ? Math.floor(p / 10) + (p % 10) : p;
    peso = peso === 2 ? 1 : 2;
  }
  const resto = soma % 10;
  return resto === 0 ? 0 : 10 - resto;
}

/** Soma ponderada do módulo 11, pesos 2..9 da direita para a esquerda, reiniciando em 2. */
function somaModulo11(numero: string): number {
  let soma = 0;
  let peso = 2;
  for (const d of digitos(numero).reverse()) {
    soma += d * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  return soma;
}

/**
 * DV geral do boleto (posição 5): módulo 11 de 2 a 9, "utilizando o digito 1 para os restos 0, 10 ou 1"
 * (BCB 2.926). Forma do manual Santander: (soma × 10) mod 11; resto 0, 1 ou 10 → 1.
 */
export function dvGeralBoleto(codigoSemDv43: string): number {
  const r = (somaModulo11(codigoSemDv43) * 10) % 11;
  return r === 0 || r === 1 || r === 10 ? 1 : r;
}

/** Módulo 11 da arrecadação (FEBRABAN v08): DAC = 11 − resto; resto 0 ou 1 → 0; resto 10 → 1. */
export function modulo11Arrecadacao(numero: string): number {
  const r = somaModulo11(numero) % 11;
  if (r === 0 || r === 1) return 0;
  return 11 - r; // r = 10 → 1
}

/* ------------------------------------------------------------------ */
/* Fator de vencimento                                                 */
/* ------------------------------------------------------------------ */

const BASE_FATOR = "1997-10-07";
/** "A partir de 22/02/2025, o fator de vencimento retornará para '1000'" (Santander v36). */
const REINICIO_FATOR = "2025-02-22";
const DIAS_POR_CICLO = 9000; // fatores 1000..9999

/** Fator de uma data: dias desde 07/10/1997 até 21/02/2025; depois, recomeça em 1000 a cada 9.000 dias. */
export function fatorDaData(iso: string): number {
  const d = diferencaDias(BASE_FATOR, iso);
  if (d < 1000) throw new RangeError("data anterior ao primeiro fator utilizável");
  if (iso < REINICIO_FATOR) return d;
  return 1000 + (diferencaDias(REINICIO_FATOR, iso) % DIAS_POR_CICLO);
}

/**
 * Data de um fator. O mesmo fator se repete a cada ciclo de 9.000 dias (~24,6 anos); escolhemos a data
 * do ciclo mais próxima de `hoje` e dizemos isso na tela. "0000" = sem fator (BCB 2.926) → null.
 */
/** Todas as datas possíveis de um fator (uma por ciclo de 9.000 dias). */
export function datasDoFator(fator: number): { data: string; ciclo: number }[] {
  if (fator < 1000 || fator > 9999) return [];
  const candidatos: { data: string; ciclo: number }[] = [{ data: somarDias(BASE_FATOR, fator), ciclo: 0 }];
  for (let ciclo = 1; ciclo <= 4; ciclo++) {
    candidatos.push({ data: somarDias(REINICIO_FATOR, (ciclo - 1) * DIAS_POR_CICLO + (fator - 1000)), ciclo });
  }
  return candidatos;
}

export function dataDoFator(fator: number, hoje: string): { data: string; ciclo: number } | null {
  const candidatos = datasDoFator(fator);
  if (candidatos.length === 0) return null;
  return candidatos.reduce((a, b) => (Math.abs(diferencaDias(hoje, b.data)) < Math.abs(diferencaDias(hoje, a.data)) ? b : a));
}

/* ------------------------------------------------------------------ */
/* Boleto de cobrança                                                  */
/* ------------------------------------------------------------------ */

export type ErroCodigo =
  | { codigo: "tamanho_invalido"; esperado: string; obtido: number }
  | { codigo: "dv_campo_invalido"; campo: number; esperado: number; obtido: number }
  | { codigo: "dv_geral_invalido"; esperado: number; obtido: number }
  | { codigo: "produto_invalido" }
  | { codigo: "identificador_valor_invalido"; obtido: string }
  | { codigo: "segmento_invalido"; obtido: string };

export interface Boleto {
  tipo: "boleto";
  /** 44 dígitos, na ordem do código de barras */
  codigoBarras: string;
  /** 47 dígitos, na ordem da linha digitável */
  linhaDigitavel: string;
  banco: string;
  moeda: string;
  fator: number;
  /** null quando o fator é 0000 (sem vencimento no código) */
  vencimento: string | null;
  cicloFator: number | null;
  /** null quando o valor está zerado no código ("bloqueto sem discriminação do valor") */
  valorCentavos: number | null;
  campoLivre: string;
  valido: boolean;
  erros: ErroCodigo[];
}

/** Linha digitável (47) → código de barras (44), sem validar. */
export function linhaBoletoParaCodigo(linha47: string): string {
  const l = soDigitos(linha47);
  return l.slice(0, 4) + l[32] + l.slice(33, 47) + l.slice(4, 9) + l.slice(10, 20) + l.slice(21, 31);
}

/** Código de barras (44) → linha digitável (47), calculando os DVs dos campos 1 a 3. */
export function codigoBoletoParaLinha(codigo44: string): string {
  const c = soDigitos(codigo44);
  const c1 = c.slice(0, 4) + c.slice(19, 24);
  const c2 = c.slice(24, 34);
  const c3 = c.slice(34, 44);
  return c1 + modulo10(c1) + c2 + modulo10(c2) + c3 + modulo10(c3) + c[4] + c.slice(5, 19);
}

function decodificarBoleto(codigo: string, linha: string, erros: ErroCodigo[], hoje: string): Boleto {
  const dvEsperado = dvGeralBoleto(codigo.slice(0, 4) + codigo.slice(5));
  if (Number(codigo[4]) !== dvEsperado) erros.push({ codigo: "dv_geral_invalido", esperado: dvEsperado, obtido: Number(codigo[4]) });
  const fator = Number(codigo.slice(5, 9));
  const venc = dataDoFator(fator, hoje);
  const valor = Number(codigo.slice(9, 19));
  return {
    tipo: "boleto",
    codigoBarras: codigo,
    linhaDigitavel: linha,
    banco: codigo.slice(0, 3),
    moeda: codigo[3],
    fator,
    vencimento: venc?.data ?? null,
    cicloFator: venc?.ciclo ?? null,
    valorCentavos: valor === 0 ? null : valor,
    campoLivre: codigo.slice(19),
    valido: erros.length === 0,
    erros,
  };
}

/** Valida e decodifica um boleto a partir da linha digitável (47 dígitos). */
export function validarLinhaBoleto(entrada: string, hoje: string): Boleto | { valido: false; erros: ErroCodigo[] } {
  const l = soDigitos(entrada);
  if (l.length !== 47) return { valido: false, erros: [{ codigo: "tamanho_invalido", esperado: "47", obtido: l.length }] };
  const erros: ErroCodigo[] = [];
  const campos: [string, string, number][] = [
    [l.slice(0, 9), l[9], 1],
    [l.slice(10, 20), l[20], 2],
    [l.slice(21, 31), l[31], 3],
  ];
  for (const [num, dv, n] of campos) {
    const esp = modulo10(num);
    if (esp !== Number(dv)) erros.push({ codigo: "dv_campo_invalido", campo: n, esperado: esp, obtido: Number(dv) });
  }
  return decodificarBoleto(linhaBoletoParaCodigo(l), l, erros, hoje);
}

/** Valida e decodifica um boleto a partir do código de barras (44 dígitos, lido da imagem). */
export function validarCodigoBoleto(entrada: string, hoje: string): Boleto | { valido: false; erros: ErroCodigo[] } {
  const c = soDigitos(entrada);
  if (c.length !== 44) return { valido: false, erros: [{ codigo: "tamanho_invalido", esperado: "44", obtido: c.length }] };
  return decodificarBoleto(c, codigoBoletoParaLinha(c), [], hoje);
}

/* ------------------------------------------------------------------ */
/* Arrecadação / convênio (código iniciado por 8)                      */
/* ------------------------------------------------------------------ */

export const SEGMENTOS: Record<string, string> = {
  "1": "Prefeituras",
  "2": "Saneamento",
  "3": "Energia elétrica e gás",
  "4": "Telecomunicações",
  "5": "Órgãos governamentais",
  "6": "Carnês e assemelhados, ou empresas identificadas pelo CNPJ",
  "7": "Multas de trânsito",
  "9": "Uso exclusivo do banco",
};

export interface Arrecadacao {
  tipo: "arrecadacao";
  codigoBarras: string;
  /** 48 dígitos: 4 campos de 11 + DV */
  linhaDigitavel: string;
  segmento: string;
  descricaoSegmento: string | null;
  identificadorValor: string;
  /** "6"/"8": valor efetivo em reais; "7"/"9": quantidade de moeda ou valor de referência */
  valorEfetivo: boolean;
  modulo: 10 | 11;
  valorCentavos: number | null;
  /** 4 dígitos (código FEBRABAN) ou 8 dígitos (raiz do CNPJ, segmento 6) */
  empresa: string;
  campoLivre: string;
  /** a especificação PERMITE data AAAAMMDD nas 8 primeiras posições do campo livre; não é obrigatória */
  possivelDataNoCampoLivre: string | null;
  valido: boolean;
  erros: ErroCodigo[];
}

const dvArrecadacao = (modulo: 10 | 11, n: string) => (modulo === 10 ? modulo10(n) : modulo11Arrecadacao(n));

export function codigoArrecadacaoParaLinha(codigo44: string): string {
  const c = soDigitos(codigo44);
  const modulo = moduloDoIdentificador(c[2]) ?? 10;
  return [0, 11, 22, 33].map((i) => c.slice(i, i + 11) + dvArrecadacao(modulo, c.slice(i, i + 11))).join("");
}

function moduloDoIdentificador(id: string): 10 | 11 | null {
  if (id === "6" || id === "7") return 10;
  if (id === "8" || id === "9") return 11;
  return null;
}

function decodificarArrecadacao(codigo: string, linha: string, erros: ErroCodigo[]): Arrecadacao {
  if (codigo[0] !== "8") erros.push({ codigo: "produto_invalido" });
  const seg = codigo[1];
  if (!SEGMENTOS[seg]) erros.push({ codigo: "segmento_invalido", obtido: seg });
  const modulo = moduloDoIdentificador(codigo[2]);
  if (!modulo) erros.push({ codigo: "identificador_valor_invalido", obtido: codigo[2] });
  const mod = modulo ?? 10;
  const dvEsperado = dvArrecadacao(mod, codigo.slice(0, 3) + codigo.slice(4));
  if (modulo && Number(codigo[3]) !== dvEsperado) erros.push({ codigo: "dv_geral_invalido", esperado: dvEsperado, obtido: Number(codigo[3]) });
  const valorEfetivo = codigo[2] === "6" || codigo[2] === "8";
  const valor = Number(codigo.slice(4, 15));
  const cnpj = seg === "6";
  const campoLivre = codigo.slice(cnpj ? 23 : 19);
  const d = campoLivre.slice(0, 8);
  const iso = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  return {
    tipo: "arrecadacao",
    codigoBarras: codigo,
    linhaDigitavel: linha,
    segmento: seg,
    descricaoSegmento: SEGMENTOS[seg] ?? null,
    identificadorValor: codigo[2],
    valorEfetivo,
    modulo: mod,
    valorCentavos: valorEfetivo && valor > 0 ? valor : null,
    empresa: codigo.slice(15, cnpj ? 23 : 19),
    campoLivre,
    possivelDataNoCampoLivre: /^(19|20)\d{6}$/.test(d) && dataValida(iso) ? iso : null,
    valido: erros.length === 0,
    erros,
  };
}

/** Valida a representação numérica da arrecadação (48 dígitos: 4 × (11 + DV)). */
export function validarLinhaArrecadacao(entrada: string): Arrecadacao | { valido: false; erros: ErroCodigo[] } {
  const l = soDigitos(entrada);
  if (l.length !== 48) return { valido: false, erros: [{ codigo: "tamanho_invalido", esperado: "48", obtido: l.length }] };
  const blocos = [0, 12, 24, 36].map((i) => [l.slice(i, i + 11), l[i + 11]] as const);
  const codigo = blocos.map(([b]) => b).join("");
  const erros: ErroCodigo[] = [];
  const modulo = moduloDoIdentificador(codigo[2]);
  if (modulo) {
    blocos.forEach(([b, dv], i) => {
      const esp = dvArrecadacao(modulo, b);
      if (esp !== Number(dv)) erros.push({ codigo: "dv_campo_invalido", campo: i + 1, esperado: esp, obtido: Number(dv) });
    });
  }
  return decodificarArrecadacao(codigo, l, erros);
}

export function validarCodigoArrecadacao(entrada: string): Arrecadacao | { valido: false; erros: ErroCodigo[] } {
  const c = soDigitos(entrada);
  if (c.length !== 44) return { valido: false, erros: [{ codigo: "tamanho_invalido", esperado: "44", obtido: c.length }] };
  return decodificarArrecadacao(c, codigoArrecadacaoParaLinha(c), []);
}

/* ------------------------------------------------------------------ */
/* Entrada única                                                       */
/* ------------------------------------------------------------------ */

export type CodigoDecodificado = Boleto | Arrecadacao;
export type ResultadoCodigo = CodigoDecodificado | { valido: false; erros: ErroCodigo[] };

/** Decide pelo tamanho e pelo primeiro dígito: 47 = boleto; 48 = arrecadação; 44 = código de barras. */
export function validarCodigo(entrada: string, hoje: string): ResultadoCodigo {
  const d = soDigitos(entrada);
  if (d.length === 47) return validarLinhaBoleto(d, hoje);
  if (d.length === 48) return validarLinhaArrecadacao(d);
  if (d.length === 44) return d[0] === "8" ? validarCodigoArrecadacao(d) : validarCodigoBoleto(d, hoje);
  return { valido: false, erros: [{ codigo: "tamanho_invalido", esperado: "44, 47 ou 48", obtido: d.length }] };
}

export const ehDecodificado = (r: ResultadoCodigo): r is CodigoDecodificado => "tipo" in r;

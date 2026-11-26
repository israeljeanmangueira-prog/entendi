/**
 * Especificações usadas pelo GERADOR do benchmark, implementadas de forma INDEPENDENTE do código do app
 * (para que um erro do app não contamine o gabarito) e conferidas contra exemplos oficiais em `autoteste()`.
 *
 * Fontes consultadas em 2026-11-26:
 *  - Boleto: BCB, Carta-Circular 2.926/2000 — https://www.bcb.gov.br/pre/normativos/c_circ/2000/pdf/c_circ_2926_v1_O.pdf
 *            Santander, Código de Barras – Cobrança, v36 (abr/2025) — exemplo completo e reinício do fator em 22/02/2025
 *            https://cms.santander.com.br/sites/WPS/documentos/arq-cobranca-barras-port-jul22/25-05-06_134319_codigo-de+barras-santander-abril-2025-v36-ptbr.pdf
 *  - Arrecadação: FEBRABAN, Layout Padrão de Arrecadação v08 (vig. 01/06/2026) — seções 07 a 10
 *            https://cmsarquivos.febraban.org.br/Arquivos/documentos/PDF/Layout%20-%20C%C3%B3digo%20de%20Barras%20-%20Vers%C3%A3o%208%20-%2011_05_2026.pdf
 *  - NF-e: MOC – Visão Geral, versão 7.00 (nov/2020), seção 2.2.6 (Tabela 2-1) e 2.2.6.2 (DV da chave, exemplo com DV 5).
 *            Cópia lida: https://suporte.senior.com.br/hc/pt-br/article_attachments/33953973136788 (o documento é o MOC
 *            oficial do Portal Nacional da NF-e; o portal oficial não foi acessado nesta sessão)
 *  - CNPJ: Serpro, "Cálculo dos dígitos verificadores de CNPJ alfanumérico" (exemplo 12.ABC.345/01DE-35)
 *            https://serpro.gov.br/menu/noticias/videos/calculodvcnpjalfanaumerico.pdf
 *          Receita Federal, Perguntas e respostas — CNPJ alfanumérico (mesmo exemplo; pesos 5 4 3 2 9 8 7 6 5 4 3 2)
 *            https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/perguntas-e-respostas/cnpj/cnpj-alfanumerico.pdf
 */

const dig = (s: string) => [...s].map(Number);

/** Pesos 2..9 da direita para a esquerda, reiniciando. */
function somaPesos2a9(valores: number[]): number {
  let soma = 0;
  let p = 2;
  for (const v of [...valores].reverse()) {
    soma += v * p;
    p = p === 9 ? 2 : p + 1;
  }
  return soma;
}

/* ------------------------------- boleto ------------------------------- */

export function mod10(n: string): number {
  let soma = 0;
  let p = 2;
  for (const d of dig(n).reverse()) {
    const x = d * p;
    soma += Math.floor(x / 10) + (x % 10);
    p = p === 2 ? 1 : 2;
  }
  return (10 - (soma % 10)) % 10;
}

/** DV geral do boleto: (soma × 10) mod 11; 0, 1 ou 10 → 1 (BCB 2.926; Santander v36). */
export function dvBoleto(sem43: string): number {
  const r = (somaPesos2a9(dig(sem43)) * 10) % 11;
  return r === 0 || r === 1 || r === 10 ? 1 : r;
}

export function linhaDoCodigoBoleto(c: string): string {
  const f1 = c.slice(0, 4) + c.slice(19, 24);
  const f2 = c.slice(24, 34);
  const f3 = c.slice(34, 44);
  return f1 + mod10(f1) + f2 + mod10(f2) + f3 + mod10(f3) + c[4] + c.slice(5, 19);
}

const DIA = 86_400_000;
const diaUTC = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DIA;
export const isoDe = (d: number) => new Date(d * DIA).toISOString().slice(0, 10);

/** Fator: dias desde 07/10/1997; a partir de 22/02/2025, 1000 + dias desde 22/02/2025 (Santander v36). */
export function fator(iso: string): number {
  if (iso >= "2025-02-22") return 1000 + ((diaUTC(iso) - diaUTC("2025-02-22")) % 9000);
  return diaUTC(iso) - diaUTC("1997-10-07");
}

/* ---------------------------- arrecadação ----------------------------- */

export function mod11Arrecadacao(n: string): number {
  const r = somaPesos2a9(dig(n)) % 11;
  return r === 0 || r === 1 ? 0 : 11 - r;
}

/* ---------------------------- NF-e e CNPJ ----------------------------- */

/** DV da chave de acesso: módulo 11, pesos 2..9; resto 0 ou 1 → 0 (MOC 7.00, 2.2.6.2). */
export function dvChaveNFe(chave43: string): number {
  const r = somaPesos2a9(dig(chave43)) % 11;
  return r === 0 || r === 1 ? 0 : 11 - r;
}

/** DVs do CNPJ (numérico ou alfanumérico): valor = ASCII − 48; pesos 2..9; resto 0 ou 1 → 0 (Serpro/RFB). */
export function dvsCNPJ(base12: string): string {
  const val = (s: string) => [...s].map((c) => c.charCodeAt(0) - 48);
  const dv = (s: string) => {
    const r = somaPesos2a9(val(s)) % 11;
    return r === 0 || r === 1 ? 0 : 11 - r;
  };
  const d1 = dv(base12);
  return `${d1}${dv(base12 + d1)}`;
}

/** Confere tudo contra os exemplos oficiais. Lança erro se algo não bater (o gerador não roda). */
export function autoteste(): string[] {
  const ok: string[] = [];
  const conf = (nome: string, obtido: unknown, esperado: unknown) => {
    if (obtido !== esperado) throw new Error(`autoteste falhou: ${nome}: obtido ${obtido}, esperado ${esperado}`);
    ok.push(`${nome}: ${esperado}`);
  };
  // Santander v36: exemplo completo
  const cod = "03398204600000273719028203356661245780020101";
  conf("Santander DV geral (pág. 8)", dvBoleto(cod.slice(0, 4) + cod.slice(5)), 8);
  conf("Santander campo 1 (pág. 12)", mod10("033990282"), 7);
  conf("Santander campo 2 (pág. 13)", mod10("0335666124"), 3);
  conf("Santander campo 3 (pág. 14)", mod10("5780020101"), 4);
  conf("Santander IPTE completo (pág. 15)", linhaDoCodigoBoleto(cod), "03399028270335666124357800201014820460000027371");
  conf("Santander fator 06/12/2000", fator("2000-12-06"), 1156);
  conf("Santander fator 22/02/2025", fator("2025-02-22"), 1000);
  conf("Santander fator 24/02/2025", fator("2025-02-24"), 1002);
  // FEBRABAN v08
  conf("FEBRABAN módulo 10 de 01230067896 (seção 07)", mod10("01230067896"), 3);
  conf("FEBRABAN módulo 11 de 01230067896 (seção 09)", mod11Arrecadacao("01230067896"), 0);
  conf("FEBRABAN DV geral módulo 10 (seção 08)", mod10("822" + "0000215048200974123220154098290108605940"), 1);
  conf("FEBRABAN DV geral módulo 11 (seção 10)", mod11Arrecadacao("822" + "0000215048200974123220154098290108605940"), 0);
  // MOC 7.00, 2.2.6.2
  conf("MOC NF-e DV da chave (soma 644)", dvChaveNFe("5206043300991100250655012000000780026730161"), 5);
  // Serpro / RFB
  conf("Serpro CNPJ alfanumérico 12ABC34501DE", dvsCNPJ("12ABC34501DE"), "35");
  return ok;
}

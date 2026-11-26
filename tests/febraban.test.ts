import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  codigoArrecadacaoParaLinha,
  codigoBoletoParaLinha,
  dataDoFator,
  dvGeralBoleto,
  ehDecodificado,
  fatorDaData,
  linhaBoletoParaCodigo,
  modulo10,
  modulo11Arrecadacao,
  validarCodigo,
  validarCodigoArrecadacao,
  validarLinhaArrecadacao,
  validarLinhaBoleto,
  type Arrecadacao,
  type Boleto,
} from "@/lib/documentos/febraban";

/*
 * Vetores OFICIAIS (conferidos em 2026-11-26):
 *  - Santander, Código de Barras – Cobrança v36 (abr/2025), págs. 5 a 15
 *  - FEBRABAN, Layout de Arrecadação v08 (vigência 01/06/2026), seções 07 a 10
 */
const SANTANDER_CODIGO = "03398204600000273719028203356661245780020101";
const SANTANDER_LINHA = "03399028270335666124357800201014820460000027371"; // "033990282.7 0335666124.3 5780020101.4 8 20460000027371"

describe("vetores oficiais — boleto (Santander v36)", () => {
  it("módulo 10 dos campos 1, 2 e 3 (págs. 12 a 14)", () => {
    expect(modulo10("033990282")).toBe(7);
    expect(modulo10("0335666124")).toBe(3);
    expect(modulo10("5780020101")).toBe(4);
  });
  it("DV geral do código de barras = 8 (soma 696, págs. 7 e 8)", () => {
    expect(dvGeralBoleto(SANTANDER_CODIGO.slice(0, 4) + SANTANDER_CODIGO.slice(5))).toBe(8);
  });
  it("linha digitável completa ↔ código de barras (pág. 15)", () => {
    expect(codigoBoletoParaLinha(SANTANDER_CODIGO)).toBe(SANTANDER_LINHA);
    expect(linhaBoletoParaCodigo(SANTANDER_LINHA)).toBe(SANTANDER_CODIGO);
    const b = validarLinhaBoleto("033990282.7 0335666124.3 5780020101.4 8 20460000027371", "2003-05-01") as Boleto;
    expect(b.valido).toBe(true);
    expect(b.banco).toBe("033");
    expect(b.moeda).toBe("9");
    expect(b.fator).toBe(2046);
    expect(b.valorCentavos).toBe(27371); // R$ 273,71
  });
  it("fator de vencimento: exemplos da pág. 5 (base 07/10/1997 e reinício em 22/02/2025)", () => {
    expect(fatorDaData("2000-12-06")).toBe(1156);
    expect(fatorDaData("2000-12-15")).toBe(1165);
    expect(fatorDaData("2000-12-30")).toBe(1180);
    expect(fatorDaData("2025-02-22")).toBe(1000);
    expect(fatorDaData("2025-02-23")).toBe(1001);
    expect(fatorDaData("2025-02-24")).toBe(1002);
    expect(fatorDaData("2025-02-21")).toBe(9999); // último dia do primeiro ciclo
  });
  it("data do fator escolhe o ciclo mais próximo de hoje", () => {
    expect(dataDoFator(1156, "2000-11-01")).toEqual({ data: "2000-12-06", ciclo: 0 });
    expect(dataDoFator(1000, "2026-11-26")).toEqual({ data: "2025-02-22", ciclo: 1 });
    expect(dataDoFator(fatorDaData("2026-12-10"), "2026-11-26")?.data).toBe("2026-12-10");
  });
  it("fator 0000 = código sem fator de vencimento (BCB, Carta-Circular 2.926, item 2)", () => {
    expect(dataDoFator(0, "2026-11-26")).toBeNull();
  });
});

describe("vetores oficiais — arrecadação (FEBRABAN v08)", () => {
  it("módulo 10 de 01230067896 = 3 (seção 07)", () => expect(modulo10("01230067896")).toBe(3));
  it("módulo 11 de 01230067896 = 0 (seção 09, resto 0)", () => expect(modulo11Arrecadacao("01230067896")).toBe(0));
  const resto40 = "0000215048200974123220154098290108605940";
  it("DV geral módulo 10 = 1 (seção 08, soma 139)", () => expect(modulo10("822" + resto40)).toBe(1));
  it("DV geral módulo 11 = 0 (seção 10, soma 705, resto 1)", () => expect(modulo11Arrecadacao("822" + resto40)).toBe(0));
});

/* ------------------------------------------------------------------ */
/* Propriedades: gerar válidos e corromper 1 dígito                    */
/* ------------------------------------------------------------------ */

const dig = (n: number) => fc.array(fc.integer({ min: 0, max: 9 }), { minLength: n, maxLength: n }).map((a) => a.join(""));

/** boleto válido: banco, moeda 9, fator, valor, campo livre → DV calculado */
const boletoValido = fc.tuple(dig(3), fc.integer({ min: 1000, max: 9999 }), dig(10), dig(25)).map(([banco, fator, valor, livre]) => {
  const sem = banco + "9" + String(fator) + valor + livre;
  return sem.slice(0, 4) + dvGeralBoleto(sem) + sem.slice(4);
});

const arrecadacaoValida = fc
  .tuple(fc.constantFrom("1", "2", "3", "4", "5", "6", "7", "9"), fc.constantFrom("6", "7", "8", "9"), dig(40))
  .map(([seg, id, resto]) => {
    const sem = "8" + seg + id + resto;
    const dv = id === "6" || id === "7" ? modulo10(sem) : modulo11Arrecadacao(sem);
    return sem.slice(0, 3) + dv + sem.slice(3);
  });

const trocar = (s: string, pos: number, delta: number) => s.slice(0, pos) + String((Number(s[pos]) + delta) % 10) + s.slice(pos + 1);

describe("propriedades (fast-check)", () => {
  it("boleto válido gerado: código → linha → código é identidade, e valida", () => {
    fc.assert(
      fc.property(boletoValido, (cod) => {
        const linha = codigoBoletoParaLinha(cod);
        expect(linhaBoletoParaCodigo(linha)).toBe(cod);
        expect(validarLinhaBoleto(linha, "2026-11-26").valido).toBe(true);
      }),
      { numRuns: 500 },
    );
  });

  it("boleto: 1 dígito alterado nos campos 1–3 SEMPRE é detectado (módulo 10 do campo)", () => {
    fc.assert(
      fc.property(boletoValido, fc.integer({ min: 0, max: 31 }), fc.integer({ min: 1, max: 9 }), (cod, pos, delta) => {
        if (pos === 32) return;
        const linha = codigoBoletoParaLinha(cod);
        expect(validarLinhaBoleto(trocar(linha, pos, delta), "2026-11-26").valido).toBe(false);
      }),
      { numRuns: 2000 },
    );
  });

  it("boleto: no campo 5 (fator + valor, sem DV próprio) só escapa quando o DV geral colapsa para 1", () => {
    // O DV geral vale 1 para três restos diferentes (0, 1 e 10). Se a troca de um dígito leva a soma de
    // um desses restos para outro, a alteração NÃO é detectável por definição da especificação.
    let escapes = 0;
    let total = 0;
    fc.assert(
      fc.property(boletoValido, fc.integer({ min: 33, max: 46 }), fc.integer({ min: 1, max: 9 }), (cod, pos, delta) => {
        const linha = codigoBoletoParaLinha(cod);
        const adulterada = trocar(linha, pos, delta);
        total++;
        if (validarLinhaBoleto(adulterada, "2026-11-26").valido) {
          escapes++;
          expect(Number(cod[4])).toBe(1);
        }
      }),
      { numRuns: 3000 },
    );
    // medido: ~6% das trocas de 1 dígito no campo 5 passam (limite da especificação, não do código).
    // Por isso o plugin também compara valor e vencimento do código com o que está impresso.
    expect(escapes / total).toBeLessThan(0.09);
  });

  it("arrecadação válida gerada: código → linha → valida; 1 dígito alterado em qualquer posição é detectado (módulo 10)", () => {
    fc.assert(
      fc.property(
        arrecadacaoValida.filter((c) => c[2] === "6" || c[2] === "7"),
        fc.integer({ min: 0, max: 47 }),
        fc.integer({ min: 1, max: 9 }),
        (cod, pos, delta) => {
          const linha = codigoArrecadacaoParaLinha(cod);
          expect(validarLinhaArrecadacao(linha).valido).toBe(true);
          expect(validarLinhaArrecadacao(trocar(linha, pos, delta)).valido).toBe(false);
        },
      ),
      { numRuns: 2000 },
    );
  });

  it("arrecadação módulo 11: 1 dígito alterado é detectado pelo DV do campo, salvo colapso do DV (restos 0 e 1 → 0)", () => {
    let escapes = 0;
    let total = 0;
    fc.assert(
      fc.property(
        arrecadacaoValida.filter((c) => c[2] === "8" || c[2] === "9"),
        fc.integer({ min: 0, max: 47 }),
        fc.integer({ min: 1, max: 9 }),
        (cod, pos, delta) => {
          const linha = codigoArrecadacaoParaLinha(cod);
          expect(validarLinhaArrecadacao(linha).valido).toBe(true);
          total++;
          if (validarLinhaArrecadacao(trocar(linha, pos, delta)).valido) escapes++;
        },
      ),
      { numRuns: 2000 },
    );
    expect(escapes / total).toBeLessThan(0.02);
  });
});

describe("decodificação", () => {
  it("entrada única decide pelo tamanho", () => {
    expect((validarCodigo(SANTANDER_LINHA, "2003-05-01") as Boleto).tipo).toBe("boleto");
    expect((validarCodigo(SANTANDER_CODIGO, "2003-05-01") as Boleto).linhaDigitavel).toBe(SANTANDER_LINHA);
    expect(validarCodigo("123", "2026-11-26")).toMatchObject({ valido: false, erros: [{ codigo: "tamanho_invalido" }] });
  });
  it("arrecadação: segmento, valor efetivo, empresa e possível data no campo livre", () => {
    const sem = "8" + "5" + "6" + "00000012345" + "1234" + "20261210" + "0".repeat(17);
    const cod = sem.slice(0, 3) + modulo10(sem) + sem.slice(3);
    const a = validarCodigoArrecadacao(cod) as Arrecadacao;
    expect(a).toMatchObject({ valido: true, segmento: "5", valorEfetivo: true, valorCentavos: 12345, empresa: "1234", possivelDataNoCampoLivre: "2026-12-10" });
    expect(ehDecodificado(validarLinhaArrecadacao(a.linhaDigitavel))).toBe(true);
  });
  it("arrecadação: identificador 7 é valor de referência (não mostra como reais)", () => {
    const sem = "8" + "1" + "7" + "00000012345" + "1234" + "0".repeat(25);
    const cod = sem.slice(0, 3) + modulo10(sem) + sem.slice(3);
    expect(validarCodigoArrecadacao(cod)).toMatchObject({ valido: true, valorEfetivo: false, valorCentavos: null });
  });
  it("arrecadação: segmento 6 usa raiz do CNPJ (8 posições) e campo livre de 21", () => {
    const sem = "8" + "6" + "8" + "00000005000" + "12345678" + "0".repeat(21);
    const cod = sem.slice(0, 3) + modulo11Arrecadacao(sem) + sem.slice(3);
    const a = validarCodigoArrecadacao(cod) as Arrecadacao;
    expect(a.empresa).toBe("12345678");
    expect(a.campoLivre).toHaveLength(21);
  });
  it("DV geral adulterado no código de barras é apontado com o valor esperado", () => {
    const ruim = SANTANDER_CODIGO.slice(0, 4) + "3" + SANTANDER_CODIGO.slice(5);
    expect(validarCodigo(ruim, "2003-05-01")).toMatchObject({ valido: false, erros: [{ codigo: "dv_geral_invalido", esperado: 8, obtido: 3 }] });
  });
});

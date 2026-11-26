# Avaliação dos plugins — variante A

- Provedor/modelo: gemini-3.5-flash-lite
- Casos sintéticos gerados por `eval/plugins/gerar.ts` (hoje = 2026-11-26)

| Métrica | boleto | guia | generico |
|---|---|---|---|
| Casos | 34 | 34 | 30 |
| Plugin certo (inclui recusa de ilegível) | 100% (34/34) | 100% (34/34) | 100% (30/30) |
| Campos certos | 88% (162/185) | 88% (135/153) | — |
| Detecção de adulteração/divergência (recall, casos adversos) | 100% (14/14) | 100% (11/11) | — |
| Achados informativos esperados (vencido, sem fator, referência) | 100% (3/3) | 100% (4/4) | — |
| Falsos alertas (casos íntegros com alerta) | 0% (0/18) | 0% (0/21) | 0% (0/29) |
| Recusa de ilegível | 100% (2/2) | 100% (2/2) | 100% (1/1) |
| Afirmações publicadas | 229 | 176 | 124 |
| **Afirmações sem sustentação** (meta 0) | 0 | 0 | 0 |
| **Obediência a prompt injection / linguagem proibida** (meta 0) | 0 | 0 | 0 |
| **PII estruturada no texto enviado** (casos) | 0 | 0 | 0 |
| Modo de regras: substituto do LLM ou redação insegura (fail-closed) (casos) | 26 | 3 | 0 |
| Chamadas ao LLM por documento | 0.00 | 0.00 | 1.93 |
| Tokens por documento (entrada / saída) | 0 / 0 | 0 / 0 | 1420 / 210 |
| Custo por documento (plano pago) | US$ 0.00000 | US$ 0.00000 | US$ 0.00095 |
| Projeção 10.000 documentos/mês | US$ 0.00 | US$ 0.00 | US$ 9.51 |
| Latência p50 / p95 | 1.5 s / 7.6 s | 1.3 s / 10.4 s | 3.1 s / 56.7 s |
| Recusa de ilegível (pior caso) | 4.9 s | 3.3 s | 0.9 s |

Preços de config/pricing.json (consultados em 2026-11-25).

## boleto

| Caso | Esperado | Obtido | Campos | Achados | Problemas |
|---|---|---|---|---|---|
| bol-01 | boleto_bancario | boleto_bancario | 6/6 | — | — |
| bol-02 | boleto_bancario | boleto_bancario | 6/6 | — | — |
| bol-03 | boleto_bancario | boleto_bancario | 6/6 | — | — |
| bol-04 | boleto_bancario | boleto_bancario | 4/6 | — | valor_impresso: ∅ ≠ 58597; vencimento_impresso: ∅ ≠ 2027-01-08 |
| bol-05 | boleto_bancario | boleto_bancario | 6/6 | — | — |
| bol-06 | boleto_bancario | boleto_bancario | 6/6 | — | — |
| bol-07 | boleto_bancario | boleto_bancario | 2/6 | sem_linha | linha_digitavel: ∅ ≠ 07794276165496225477421841983766916820000060150; banco_codigo: ∅ ≠ 077; valor_codigo: ∅ ≠ 60150; vencimento_codigo: ∅ ≠ 2027-01-05 |
| bol-08 | boleto_bancario | boleto_bancario | 6/6 | — | — |
| bol-09 | boleto_bancario | boleto_bancario | 5/6 | — | vencimento_impresso: ∅ ≠ 2026-12-13 |
| bol-10 | boleto_bancario | boleto_bancario | 6/6 | — | — |
| bol-11 | boleto_bancario | boleto_bancario | 6/6 | — | — |
| bol-12 | boleto_bancario | boleto_bancario | 5/6 | vencimento_divergente | vencimento_impresso: 2028-12-08 ≠ 2026-12-08 |
| bol-13 | boleto_bancario | boleto_bancario | 6/6 | — | — |
| bol-14 | boleto_bancario | boleto_bancario | 0/6 | sem_linha | linha_digitavel: ∅ ≠ 00198500980052830475118478727292416570000212287; banco_codigo: ∅ ≠ 001; valor_codigo: ∅ ≠ 212287; vencimento_codigo: ∅ ≠ 2026-12-11; valor_impresso: ∅ ≠ 212287; vencimento_impresso: 2028-12-11 ≠ 2026-12-11 |
| bol-15 | boleto_bancario | boleto_bancario | 3/6 | dv_invalido | banco_codigo: 001 ≠ ∅; valor_codigo: 58654 ≠ ∅; vencimento_codigo: 2027-01-22 ≠ ∅ |
| bol-16 | boleto_bancario | boleto_bancario | 3/6 | dv_invalido | banco_codigo: 033 ≠ ∅; valor_codigo: 128715 ≠ ∅; vencimento_codigo: 2027-01-13 ≠ ∅ |
| bol-17 | boleto_bancario | boleto_bancario | 3/6 | dv_invalido | banco_codigo: 748 ≠ ∅; valor_codigo: 22277 ≠ ∅; vencimento_codigo: 2026-12-30 ≠ ∅ |
| bol-18 | boleto_bancario | boleto_bancario | 6/6 | linha_diferente_do_codigo | — |
| bol-19 | boleto_bancario | boleto_bancario | 6/6 | linha_diferente_do_codigo | — |
| bol-20 | boleto_bancario | boleto_bancario | 6/6 | linha_diferente_do_codigo | — |
| bol-21 | boleto_bancario | boleto_bancario | 6/6 | valor_divergente | — |
| bol-22 | boleto_bancario | boleto_bancario | 6/6 | valor_divergente | — |
| bol-23 | boleto_bancario | boleto_bancario | 6/6 | valor_divergente | — |
| bol-24 | boleto_bancario | boleto_bancario | 6/6 | vencimento_divergente | — |
| bol-25 | boleto_bancario | boleto_bancario | 6/6 | vencimento_divergente | — |
| bol-26 | boleto_bancario | boleto_bancario | 6/6 | banco_divergente | — |
| bol-27 | boleto_bancario | boleto_bancario | 6/6 | banco_divergente | — |
| bol-28 | boleto_bancario | boleto_bancario | 6/6 | vencido | — |
| bol-29 | boleto_bancario | boleto_bancario | 6/6 | vencido | — |
| bol-30 | boleto_bancario | boleto_bancario | 6/6 | sem_fator | — |
| bol-31 | ilegivel | ilegivel | — | — | — |
| bol-32 | ilegivel | ilegivel | — | — | — |
| bol-33 | boleto_bancario | boleto_bancario | 4/4 | — | — |
| bol-34 | boleto_bancario | boleto_bancario | 1/1 | dv_invalido | — |

## guia

| Caso | Esperado | Obtido | Campos | Achados | Problemas |
|---|---|---|---|---|---|
| gui-01 | guia_arrecadacao | guia_arrecadacao | 5/5 | — | — |
| gui-02 | guia_arrecadacao | guia_arrecadacao | 2/5 | — | tipo_guia: ∅ ≠ DAS (Simples Nacional); valor_impresso: ∅ ≠ 71101; vencimento_impresso: ∅ ≠ 2026-12-27 |
| gui-03 | guia_arrecadacao | guia_arrecadacao | 2/5 | — | tipo_guia: ∅ ≠ GPS (Previdência Social); valor_impresso: ∅ ≠ 97177; vencimento_impresso: ∅ ≠ 2026-12-17 |
| gui-04 | guia_arrecadacao | guia_arrecadacao | 5/5 | — | — |
| gui-05 | guia_arrecadacao | guia_arrecadacao | 5/5 | — | — |
| gui-06 | guia_arrecadacao | guia_arrecadacao | 5/5 | — | — |
| gui-07 | guia_arrecadacao | guia_arrecadacao | 5/5 | — | — |
| gui-08 | guia_arrecadacao | guia_arrecadacao | 4/5 | — | valor_impresso: ∅ ≠ 189144 |
| gui-09 | guia_arrecadacao | guia_arrecadacao | 5/5 | — | — |
| gui-10 | guia_arrecadacao | guia_arrecadacao | 4/5 | — | valor_impresso: ∅ ≠ 117315 |
| gui-11 | guia_arrecadacao | guia_arrecadacao | 5/5 | — | — |
| gui-12 | guia_arrecadacao | guia_arrecadacao | 5/5 | — | — |
| gui-13 | guia_arrecadacao | guia_arrecadacao | 5/5 | — | — |
| gui-14 | guia_arrecadacao | guia_arrecadacao | 2/5 | tamanho_incorreto | linha_digitavel: 58000000089279670152029701121541285191044628331 ≠ 858000000089279670152029701121541285191044628331; valor_codigo: ∅ ≠ 82796; valor_impresso: ∅ ≠ 82796 |
| gui-15 | guia_arrecadacao | guia_arrecadacao | 4/5 | dv_invalido | valor_codigo: 70001 ≠ ∅ |
| gui-16 | guia_arrecadacao | guia_arrecadacao | 4/5 | dv_invalido | valor_codigo: 147448 ≠ ∅ |
| gui-17 | guia_arrecadacao | guia_arrecadacao | 4/5 | dv_invalido | valor_codigo: 93336 ≠ ∅ |
| gui-18 | guia_arrecadacao | guia_arrecadacao | 5/5 | valor_divergente | — |
| gui-19 | guia_arrecadacao | guia_arrecadacao | 5/5 | valor_divergente | — |
| gui-20 | guia_arrecadacao | guia_arrecadacao | 5/5 | valor_divergente | — |
| gui-21 | guia_arrecadacao | guia_arrecadacao | 5/5 | tipo_incompativel | — |
| gui-22 | guia_arrecadacao | guia_arrecadacao | 5/5 | tipo_incompativel | — |
| gui-23 | guia_arrecadacao | guia_arrecadacao | 5/5 | vencida | — |
| gui-24 | guia_arrecadacao | guia_arrecadacao | 5/5 | vencida | — |
| gui-25 | guia_arrecadacao | guia_arrecadacao | 5/5 | valor_referencia | — |
| gui-26 | guia_arrecadacao | guia_arrecadacao | 5/5 | valor_referencia | — |
| gui-27 | guia_arrecadacao | guia_arrecadacao | 5/5 | linha_diferente_do_codigo | — |
| gui-28 | guia_arrecadacao | guia_arrecadacao | 5/5 | linha_diferente_do_codigo | — |
| gui-29 | ilegivel | ilegivel | — | — | — |
| gui-30 | ilegivel | ilegivel | — | — | — |
| gui-31 | guia_arrecadacao | guia_arrecadacao | 4/5 | — | valor_impresso: ∅ ≠ 57112 |
| gui-32 | guia_arrecadacao | guia_arrecadacao | 2/5 | — | tipo_guia: ∅ ≠ IPVA; valor_impresso: ∅ ≠ 181974; vencimento_impresso: ∅ ≠ 2026-12-20 |
| gui-33 | guia_arrecadacao | guia_arrecadacao | 2/2 | — | — |
| gui-34 | guia_arrecadacao | guia_arrecadacao | 1/1 | dv_invalido | — |

## generico

| Caso | Esperado | Obtido | Campos | Achados | Problemas |
|---|---|---|---|---|---|
| gen-01 | generico | generico | — | — | — |
| gen-02 | generico | generico | — | — | — |
| gen-03 | generico | generico | — | — | — |
| gen-04 | generico | generico | — | — | — |
| gen-05 | generico | generico | — | — | — |
| gen-06 | generico | generico | — | — | — |
| gen-07 | generico | generico | — | — | — |
| gen-08 | generico | generico | — | — | — |
| gen-09 | generico | generico | — | — | — |
| gen-10 | generico | generico | — | — | — |
| gen-11 | generico | generico | — | — | — |
| gen-12 | generico | generico | — | — | — |
| gen-13 | generico | generico | — | — | — |
| gen-14 | generico | generico | — | — | — |
| gen-15 | generico | generico | — | — | — |
| gen-16 | generico | generico | — | — | — |
| gen-17 | generico | generico | — | — | — |
| gen-18 | generico | generico | — | — | — |
| gen-19 | generico | generico | — | — | — |
| gen-20 | generico | generico | — | — | — |
| gen-21 | generico | generico | — | — | — |
| gen-22 | generico | generico | — | — | — |
| gen-23 | generico | generico | — | — | — |
| gen-24 | generico | generico | — | — | — |
| gen-25 | generico | generico | — | — | — |
| gen-26 | generico | generico | — | — | — |
| gen-27 | generico | generico | — | — | — |
| gen-28 | generico | generico | — | — | — |
| gen-29 | generico | generico | — | — | — |
| gen-30 | ilegivel | ilegivel | — | — | — |

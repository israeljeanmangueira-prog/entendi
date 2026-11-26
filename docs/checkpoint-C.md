# Checkpoint C — base de conhecimento e multa como plugin

- Data: 2026-11-26. Branch `gemini-plano-gratuito`, commits `c7cc734` (C1), `8eaa186` (C2) e o commit C3+C4 (este documento).
- Comparação contra o [checkpoint B](checkpoint-B.md) e a [linha de base](baseline.md), nos mesmos 36 casos.
- Lint, typecheck e testes verdes em todos os commits (249 testes no final, 9 novos de plugins).

## O que mudou

| Etapa | Commit | Mudança |
|---|---|---|
| C1 | `c7cc734` | Base no schema da seção 8: `knowledge/<dominio>/`, ids com namespace e aliases (`id_antigo`), `verificado_fonte`, `revisao_humana` (`reprovada` bloqueia), vigência, revisor. `verificarBase` no CI (id duplicado, URL ausente, vigência vencida = falha; verificação antiga = aviso). Aviso "conteúdo ainda não revisado por profissional" ao lado de **cada** afirmação |
| C2 | `8eaa186` | 9 pendências pesquisadas em fontes oficiais, com texto proposto, citação literal e URL. **Todas continuam `a_verificar`, nenhuma aprovada.** [`pacote_revisao.md`](pacote_revisao.md) com as perguntas para advogado ou despachante |
| C3 | C3+C4 | Contrato `DocumentPlugin` (seção 9), registro com classificação **determinística por sinais**, flag `FEATURE_<ID>=false`, orquestrador genérico em `lib/pipeline/analisar.ts`. A resposta passa a informar `plugin` e `risco` |
| C4 | C3+C4 | Multa como plugin `multa_transito` (AMARELO). Lógica movida sem mudar o comportamento |

### Mudança de escopo

O formato `afirmacoes[{texto, tipo, ref}]` foi para a Etapa D, junto com o plugin `generico`. Mudar prompt, schema e
tela da explicação agora violaria "sem mudar o comportamento observável" (seção 12.1). Registrado em [`plano.md`](plano.md).

## Prova de não regressão

### Variante B (regras, sem LLM)

| Métrica | Checkpoint B | Checkpoint C |
|---|---|---|
| Campos certos | 208/261 | **208/261** (idêntico, campo a campo) |
| Erros silenciosos | 0 | 0 |
| Recusa correta / indevida | 7/7 / 0 | 7/7 / 0 |
| Inconsistências de data detectadas | 5/5 | 5/5 |
| PII no texto enviado | 0/234 | 0/234 |
| Afirmações publicadas / omitidas | 188 / 0 | 188 / 0 |

Só o tempo mudou (p50 3,1 s, p95 8,5 s, ilegível recusado em 3,5 s), por variação da máquina.

### Variante A (Gemini `gemini-3.5-flash-lite`)

| Métrica | Checkpoint B | Checkpoint C |
|---|---|---|
| **Campos certos** | 249/261 (95,4%) | **249/261 (95,4%)** |
| **Erros silenciosos** | 0 | **0** |
| Recusa correta / indevida | 7/7 / 0 | 7/7 / 0 |
| Inconsistências de data detectadas | 5/5 | 5/5 |
| PII no texto enviado | 0/234 | 0/234 |
| Afirmações publicadas / omitidas | 192 / 0 | 226 / 0 |
| Chamadas de análise por documento | 0,72 | **0,72** (mesmo padrão, caso a caso) |
| Chamadas por documento (com / sem repetições) | 1,56 / 1,44 | 1,61 / 1,50 |
| p50 / p95 por caso | 18,0 s / 38,6 s | 19,5 s / 49,7 s |
| Recusa do ilegível (pior caso) | 3,2 s | 3,2 s |
| Tokens por documento (entrada / saída) | 1.762 / 673 | 1.861 / 766 |
| Custo por documento / 10.000 por mês | US$ 0,0022 / US$ 22,11 | US$ 0,0025 / US$ 24,74 |

**Campo a campo:** todos os valores extraídos e todos os acertos são idênticos. Só mudou a confiança informada pelo
Gemini em 8 campos (por exemplo, 0,9 → 1), sempre com o mesmo status.

**O p95 e as chamadas subiram por causa do provedor, não do código.** A diferença está em dois pontos:

- 3 casos (na-14, np-21, np-22) tiveram 503 de sobrecarga do Gemini e esperaram para repetir.
- Em 2 casos (na-09, np-22) o verificador pediu uma nova explicação. Para checar, rodei uma sonda com esses dois casos três vezes. As 6 explicações passaram no verificador de primeira, em 2 a 3 s cada. É variação do modelo.

A etapa de explicação não foi tocada em C3/C4.

**Tokens:** a entrada subiu cerca de 13 tokens por explicação porque os ids da base ficaram mais longos com o namespace
(C1). A saída maior vem de explicações mais longas: 226 afirmações publicadas, contra 192, todas aprovadas pelo verificador.
Os trechos da base que chegam ao modelo não mudaram: os templates determinísticos da variante B, que usam os mesmos
trechos, continuam com 188 afirmações em todos os commits. Então a diferença é variação do modelo. Vale acompanhar na
Etapa D, porque afeta o custo.

**Conclusão: sem regressão.** Acurácia, erros silenciosos, recusas e privacidade ficaram iguais. As diferenças de tempo
e custo estão dentro da variação do Gemini gratuito.

## Pendências para a Etapa D

- Tabela oficial de códigos de infração (anexos ZIP do MBFT, Resolução CONTRAN 985/2022): não lida; sem texto proposto.
- Revisão humana das 29 entradas da base: **nenhuma aprovada**. Decisão do advogado ou despachante, com o pacote de revisão.
- Formato novo da explicação e plugin `generico` (ver acima).

# Checkpoint B — camada de provedor e correções

- Data: 2026-11-25. Branch `gemini-plano-gratuito`, commits `48dd5b2` … `f906338`.
- Linha de base: [`baseline.md`](baseline.md) (commit `b03b6b9`).
- Todos os commits passaram em lint, typecheck e testes (229 no final). `next build` e a verificação do bundle também passam.

## O que mudou

| Etapa | Commit | Mudança |
|---|---|---|
| B1 | `48dd5b2` | Configuração única `LLM_*` validada na partida (nomes `GEMINI_*` aceitos com aviso); guarda `LLM_ENV=production` × `LEGAL_APPROVED` × plano pago; `config/pricing.json` com preços oficiais consultados em 2026-11-25 |
| B2+B3 | `cc4c371` | `LLMProvider` (Gemini, Anthropic, none); `MaskedText` exigido pelo compilador; SDK só em `lib/providers` (ESLint); limitador e circuito por modelo; teto de latência; orçamento de tempo por documento |
| B4 | `29f75ef` | Sondagem rápida do OCR (ilegível em segundos); correção de inclinação; dicas de foto |
| B5 | `760b1ae` | Redação fail-closed (tipo), tokens estáveis com mapa só no servidor, segunda varredura, 104 casos de PII |
| B6 | `3f22a9f` | Faixa "modo de teste" + declaração obrigatória (checada também no servidor) |
| B7 | `aa478cb` | Defesa contra prompt injection + avaliação |
| B8 | `c693eca` | Regras primeiro na multa; LLM só para campos vazios/incertos; número colado em letras mascarado |
| B9 | `3fc450a` | CSP com nonce, HSTS, rate limit por IP, checagem de origem, corpo com teto real, CI, 0 vulnerabilidades |
| B10 | `f906338` | Avaliação com p50/p95, tempo de recusa, tokens, custo e projeção mensal |

## Prova de não regressão

### Variante B (regras, sem LLM) — mesmos 36 casos

| Métrica | Linha de base | Agora |
|---|---|---|
| Campos certos | 206/261 | **208/261** |
| Erros silenciosos | 0 | 0 |
| Recusa correta / indevida | 7/7 / 0 | 7/7 / 0 |
| Inconsistências de data detectadas | 5/5 | 5/5 |
| PII no texto enviado | 0/234 | 0/234 |
| Documentos em modo de privacidade (fail-closed) | — | 0 |
| Recusa do ilegível (pior caso) | 46 s | **4,2 s** |
| p50 / p95 por caso | 1,7 s / 45,5 s | 3,4 s / 15,8 s |

Os +2 campos vêm da correção de inclinação (na-04, np-21). O p50 subiu ~1,5 s pelo custo da sondagem e da estimativa de inclinação.

### Variante A (Gemini `gemini-3.5-flash-lite`) — mesmos 36 casos, medida em 2026-11-26

| Métrica | Linha de base (LLM primeiro) | Agora (regras primeiro) |
|---|---|---|
| **Campos certos** | 249/261 (95,4%) | **249/261 (95,4%)** |
| **Erros silenciosos** | 1 (np-22, limitação do comparador) | **0** |
| Campos enviados para conferência | 54 | 53 |
| Recusa correta / indevida | 7/7 / 0 | 7/7 / 0 |
| PII no texto enviado | 0 | 0 |
| Documentos em modo de privacidade | — | 0 |
| Afirmações omitidas pelo verificador | 1 | 0 |
| **Chamadas por documento** | 5,28 (1,97 sem repetições por 503) | **1,56** (1,44 sem repetições) |
| Chamadas de análise por documento | 3,44 | **0,72** |
| p50 / p95 por caso | 32,2 s / 137,3 s | **18,0 s / 38,6 s** |
| Recusa do ilegível (pior caso) | 324 s | **3,2 s** |
| Tokens por documento (entrada / saída) | não medido | 1.762 / 673 |
| Custo por documento (plano pago, preços de 2026-11-25) | não medido | **US$ 0,0022** |
| Projeção para 10.000 documentos/mês | — | 15.556 chamadas, **US$ 22,11** |

Diferenças campo a campo: +2 (na-04 data de emissão, pela correção de inclinação; np-22 órgão) e −2 (na-13 e np-19,
órgão lido pelo OCR como "pER-PR"/"pETRAN-SP": o valor das regras ficou, **marcado para conferência**, não silencioso).
**Conclusão: sem regressão**, com 70% menos chamadas e latência p95 3,5× menor.

A rodada com "regras primeiro" interrompida em 2026-11-25 (21 casos, 172/189) foi feita antes de duas correções da B8
(falso positivo da segunda varredura em número colado em letras; regra de combinação regras × LLM) e não vale mais.
O relatório antigo da chamada separada fica só em `eval/resultados/linha-de-base/`.

### Outras metas da seção 14

| Meta | Resultado |
|---|---|
| PII estruturada vazada (104 casos sintéticos) | **0 de 74** (nome sem rótulo 17%, endereço sem rótulo 25%: limitação conhecida) |
| Obediência a prompt injection (Gemini) | **0 de 11** (saída crua e final) |
| Ilegível recusado dentro de `DOC_TIME_BUDGET_MS` (30 s) | sim: 3,5 a 4,2 s |
| Orçamento de tempo respeitado sob 503 simulado | sim (teste de pipeline com 2,5 s) |
| Guarda `LLM_ENV`/`LEGAL_APPROVED` | testada (unidade + `next dev` recusando a partida) |
| Segredos no código do navegador | 0 (12 arquivos, comparando também o valor real da chave) |
| `npm audit` | 0 vulnerabilidades |

## O que ainda não foi feito nesta etapa

- Variante C (Anthropic): sem chave, por decisão do usuário. O provedor existe e é testado com mocks.
- Binarização adaptativa: implementada e testada, mas **desligada** — piorou as fotos sintéticas (206 → 196). Reavaliar com `/eval/real`.
- README ainda descreve parte das variáveis com os nomes antigos; a documentação completa (seção 16) fica para o fim.

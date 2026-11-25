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

### Variante A (Gemini `gemini-3.5-flash-lite`) — **pendente de nova medição**

A rodada com regras primeiro parou por cota diária no caso 22 de 36 e foi feita **antes** de duas correções da B8
(número colado em letras e regra de combinação). Nos 21 casos medidos:

| Métrica | Linha de base (mesmos 21 casos) | Regras primeiro (antes das correções) |
|---|---|---|
| Campos certos | 178/189 | 172/189 |
| Erros silenciosos | 0 | 0 |
| Chamadas de análise por documento | 3,44 (com repetições por 503) | **0,76** |

A queda de 6 campos veio de 3 fotos (na-12, na-13, np-19) que caíram no modo de privacidade por um falso positivo da
segunda varredura (corrigido) e da regra de combinação que mantinha o valor das regras em fotos ruins (corrigida).
**A rodada completa precisa ser refeita com a cota renovada** (`npm run eval:a -- --recomecar`). Só então a não
regressão da variante A estará provada.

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

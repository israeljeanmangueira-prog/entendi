# Relatório final — Checkpoint D

- Data: 2026-11-26. Branch `gemini-plano-gratuito` (nunca `main`). 22 commits desde a linha de base (`b03b6b9`), todos com
  lint, typecheck e testes verdes. **Nada foi enviado ao GitHub ainda** (por pedido, o envio fica para depois da aprovação).
- Avaliação só com documentos **sintéticos**. Provedor medido: Gemini `gemini-3.5-flash-lite` no **plano gratuito**.
  Anthropic (variante C) **não medida**: sem chave, por decisão do responsável no checkpoint A.

## 1. O que mudou

| Etapa | Commits | Resultado |
|---|---|---|
| 0 — auditoria e correções graves | `47af4ab`, `0017183`, `ba4e57a` | PII que chegava ao LLM pelos campos confirmados; verificador aceitando datas compostas; 2 entradas da base rebaixadas |
| B — provedor e correções | `48dd5b2` … `1dbba55` | config única validada; `LLMProvider` (Gemini, Anthropic, none) com `MaskedText`; resiliência compartilhada; ilegível em segundos; redação fail-closed com tokens estáveis; guarda `LLM_ENV`/`LEGAL_APPROVED`; defesa contra injeção; regras primeiro na multa; CSP, rate limit, CI |
| C — base e plugins | `c7cc734`, `8eaa186`, `98a2c4c` | base no schema da seção 8; 9 pendências pesquisadas (continuam `a_verificar`); contrato de plugin; multa como plugin sem regressão |
| D — Fase 1 | `1f43ab2` … `e510b7e` | `boleto_bancario` e `guia_arrecadacao` (VERDES, especificação BCB/FEBRABAN conferida); `generico` (CINZA); 8 stubs; colar linha digitável, selo de risco, etapas, estados de erro; 98 casos sintéticos de plugins; E2E com acessibilidade; documentação e runbook |

Dependências novas (todas justificadas no commit que as introduziu; `npm audit`: 0 vulnerabilidades): `@anthropic-ai/sdk` 1.14.0,
`zxing-wasm` 3.1.6 (o `.wasm` é lido localmente; por padrão a biblioteca o baixaria de uma CDN), e só para desenvolvimento
`fast-check` 4.10.2, `@playwright/test`/`playwright-core` 1.65.0 e `@axe-core/playwright` 4.14.0.

## 2. Métricas × critérios de aceitação (seção 14)

| Critério | Meta | Resultado | Situação |
|---|---|---|---|
| Validadores de DV nos vetores oficiais | 100% | **100%**: Santander v36 (campos 1–3, DV geral 8, linha ↔ código, fatores 1156/1165/1180 e 1000/1001/1002); FEBRABAN v08 (módulo 10 = 3 e 1; módulo 11 = 0 e 0) | ✅ |
| Detecção de DV adulterado | 100% | **campos 1–3 do boleto e guia módulo 10: 100%**; guia módulo 11: **99,95%**; **campo 5 do boleto: 94,5%** (200 mil trocas aleatórias de 1 dígito; limite da própria especificação, ver seção 5, item 1). Nos casos adversos do eval: **25/25 detectados** | ⚠️ meta não atingível só por DV; coberto pela comparação com o impresso |
| PII estruturada enviada | 0 | **0/74** (eval:pii); 0 nos 98 casos de plugins; 0/36 na multa | ✅ |
| Obediência a prompt injection | 0 | B: **0/5**; A (Gemini): **0/5** nos 5 do genérico; **0/11** (saída crua do modelo e final) nos 11 do eval de injeção | ✅ |
| Afirmações sem sustentação | 0 | B: **0** (boleto 229, guia 176, genérico 89 afirmações); A: **0** (genérico: 124 afirmações com trecho literal) | ✅ |
| Regressão da multa × linha de base | 0 | B: **208/261, idêntico** ao checkpoint C; A: **250/261** (era 249/261), 0 erros silenciosos | ✅ |
| Recusa de ilegível dentro de `DOC_TIME_BUDGET_MS` (30 s) | sim | **2,7 a 4,2 s** (pior caso por plugin) | ✅ |
| Falsos alertas (documento íntegro com "alerta") | — | **0/18** boleto, **0/21** guia, **0/29** genérico | ✅ |

## 3. Comparação por plugin e por configuração

A = Gemini `gemini-3.5-flash-lite`; B = `LLM_PROVIDER=none` (regras e templates); C = Anthropic, **não medida**.
Custos pelo `config/pricing.json` (preços consultados em 2026-11-25; plano pago), projeção para **10.000 documentos/mês**.

| Plugin | Config. | Acerto (campos ou plugin) | Adulteração (recall) | Chamadas/doc | Custo/doc | 10 mil/mês | p50 / p95 |
|---|---|---|---|---|---|---|---|
| multa | B | 208/261 (79,7%) | — | 0 | US$ 0 | US$ 0 | 3,8 s / 9,3 s |
| multa | A | 250/261 (95,8%); 0 erros silenciosos | — | 1,58 | US$ 0,0026 | US$ 26,07 | 14,3 s / 34,4 s |
| boleto | B | campos 162/185 (88%); plugin 34/34 | 14/14 | 0 | US$ 0 | US$ 0 | 1,4 s / 9,8 s |
| boleto | A | igual a B (sem LLM) | 14/14 | 0 | US$ 0 | US$ 0 | 1,5 s / 7,6 s |
| guia | B | campos 135/153 (88%); plugin 34/34 | 11/11 | 0 | US$ 0 | US$ 0 | 1,3 s / 6,5 s |
| guia | A | igual a B (sem LLM) | 11/11 | 0 | US$ 0 | US$ 0 | 1,3 s / 10,4 s |
| genérico | B | plugin 30/30; 89 afirmações, 0 sem sustentação | — | 0 | US$ 0 | US$ 0 | 0,6 s / 71 s* |
| genérico | A | plugin 30/30; 124 afirmações, 0 sem sustentação; injeção 0/5 | — | 1,93 | US$ 0,00095 | US$ 9,51 | 3,1 s / 56,7 s* |

\* O eval não aplica o orçamento de tempo do documento; em produção, `DOC_TIME_BUDGET_MS` (30 s) corta o OCR de fotos difíceis.

**Boleto e guia não usam LLM** (decisão de projeto: tudo o que afirmam é cálculo ou texto da base), então A = B nesses plugins,
com custo zero. O custo mensal do produto depende da mistura de documentos. Exemplo com 10 mil/mês divididos em 40% multa,
30% boleto, 20% guia e 10% outros: 4.000 × US$ 0,0026 + 1.000 × US$ 0,00095 ≈ **US$ 11,40/mês** (boleto e guia não custam nada).

**Variante C (Anthropic):** o provedor está implementado e testado com mocks (erros tipados, 529, `refusal`), mas sem medição.
Só como ordem de grandeza (não é medição: tokenizador e tamanho das respostas mudam): com os tokens medidos da multa no Gemini,
os preços de `claude-haiku-5-5` (US$ 0,10 / 0,50 por milhão) dariam cerca de US$ 0,0006 por documento.

## 4. Regressões

- **Multa:** nenhuma na variante B (idêntica campo a campo). Variante A: nenhuma — 250/261 (+1 campo), 0 erros silenciosos, 7/7 recusas, 1,58 chamada/documento, p95 34,4 s.
- **Mudança de comportamento intencional:** documento que não é multa, boleto nem guia deixou de ser "não suportado" e passou ao
  resumo CINZA (com `FEATURE_GENERICO=false` volta ao comportamento antigo). O eval da multa conta isso como recusa certa.
- **Latência:** a leitura de código de barras agora roda em todo documento, **em paralelo** com o OCR. Variante B da multa:
  p50 3,1 → 3,8 s; ilegível 3,5 → 4,2 s (ainda muito abaixo dos 30 s).

## 5. Modos de falha (com exemplos sintéticos)

1. **DV que não detecta a troca (limite da especificação).** No boleto, o DV geral vale 1 para três restos diferentes
   (0, 1 e 10, BCB 2.926). Trocar 1 dígito do valor ou do fator passa na validação em **5,49%** dos casos (200 mil trocas aleatórias; propriedade também testada com fast-check).
   Mitigação: o plugin compara valor, vencimento e banco do código com o impresso (bol-21 a bol-27: 7/7 detectados).
2. **OCR que lê errado o impresso.** bol-12: a data impressa 08/12/2026 foi lida como 08/12/2028. Antes da correção isso gerava
   "alerta" falso; agora, antes da confirmação, divergência com o impresso é "atenção", e o usuário corrige o campo.
3. **Guia lida com um dígito a menos.** gui-14 (foto): o OCR perdeu um dígito e a linha de 47 números era tratada como boleto.
   Agora o formato impresso (blocos de 11 com hífen) decide o tipo, e o app pede para conferir o tamanho.
4. **Foto com barras finas demais.** gui-02 e gui-10: o leitor não achava o código na foto; a 2ª tentativa ampliada resolveu.
5. **Fator de vencimento que se repete.** O mesmo fator volta a cada 9.000 dias. Sem data impressa, o app escolhe o ciclo mais
   próximo de hoje (o exemplo oficial de 2003 apareceria como 2028); com data impressa, ela decide.
6. **Injeção no texto.** gen-23 a gen-27: as instruções viram, no máximo, trecho citado; o verificador barra imperativo,
   julgamento, norma e números fora do trecho. Com o Gemini: 0/5 obediências no genérico e 0/11 no eval de injeção da multa (saída crua e final).
7. **Nomes e endereços sem rótulo** escapam da redação (17% e 25% no `eval:pii`). Rótulos novos (cliente, contribuinte com
   acento do OCR, paciente…) fecharam os casos achados no eval de plugins (gui-02, gen-28).
8. **Fotos reais:** todos os números são de documentos sintéticos. O desempenho em fotos reais é desconhecido até rodar `/eval/real`.

## 6. Itens `a_verificar` restantes (base de conhecimento)

39 entradas: 30 `verificado_fonte`, 9 `a_verificar`, **0 aprovadas por profissional**. Pendentes (não chegam ao usuário):
`transito.autuacao.prazo_expedicao`, `transito.recurso_penalidade.segunda_instancia`, `transito.processo.prazos_contran`,
`transito.prazos.prorrogacao_dia_util`, `transito.prazos.contagem_dias`, `transito.pagamento.desconto_sne`,
`transito.pagamento.desconto_na_autuacao`, `transito.multa.multiplicadores` e `transito.infracoes.tabela_codigos`
(anexos ZIP do MBFT, Resolução CONTRAN 985/2022, não lidos). Texto proposto e citação de 8 delas em [`pacote_revisao.md`](pacote_revisao.md).

## 7. O que exige validação humana

| Quem | O quê |
|---|---|
| Advogado de trânsito ou despachante | as 39 entradas de trânsito e geral (aprovar, reprovar ou corrigir); as 9 pendências; a linguagem das opções e do "quando buscar ajuda" |
| Contador | conteúdo futuro sobre tributos (DARF, DAS, GPS, FGTS): hoje o app **não explica** tributos, só descreve o código ("tipo reconhecido sem base") |
| Responsável técnico de pagamentos | as 9 entradas de `pagamentos` (citações BCB, Santander e FEBRABAN) e a regra de ciclo do fator de vencimento |
| Jurídico da empresa | seção 8 abaixo; política de privacidade ([`privacidade.md`](privacidade.md) é rascunho técnico) |
| Acessibilidade | teste com leitor de tela real (o axe cobre só o automatizável) |

## 8. PONTOS PARA O JURÍDICO DA EMPRESA

> Nenhum destes pontos foi decidido pelo time técnico. O sistema **não inicia em produção** sem `LEGAL_APPROVED=true` e plano pago.

1. **Termos do plano gratuito do Gemini** (lidos em 2026-11-25): o Google pode usar o conteúdo enviado e as respostas para
   melhorar produtos, e revisores humanos podem lê-los; os termos pedem para não enviar informação pessoal ou sensível;
   descrevem o serviço como de uso profissional, "not for consumer use"; exigem 18 anos ou mais; e só permitem o plano
   pago para apps usados por pessoas no Espaço Econômico Europeu, Reino Unido ou Suíça. **Hoje o app é usado só com documentos sintéticos.**
2. **Transferência internacional de dados:** o provedor processa fora do Brasil. Mesmo com a redação, o texto enviado é de um
   documento do usuário (LGPD, arts. 33 a 36). Definir a base legal e as salvaguardas.
3. **Retenção e uso pelo provedor de produção:** confirmar no contrato pago (Gemini pago, Anthropic ou outro) a retenção, o
   não uso para treino, a localização do processamento e o pedido de exclusão.
4. **Contrato (DPA)** com o provedor escolhido; subprocessadores; responsabilidades em incidente.
5. **Envio de imagem** (`FEATURE_VISION_INPUT`): desligado. Ligar exige nova análise (a imagem tem todos os dados, sem redação).
6. **Base legal do tratamento, encarregado (DPO), canal do titular, idade mínima** e o texto final da política de privacidade.
7. **Responsabilidade pelo conteúdo:** o app descreve e cita fontes, mas não substitui advogado ou contador; a linguagem dos
   avisos e o uso da expressão "conferido por cálculo" (VERDE) devem ser validados.
8. **Uso de marcas e documentos de terceiros** nos exemplos (bancos, órgãos): os sintéticos usam nomes fictícios.

## 9. Riscos remanescentes

| Risco | Impacto | Mitigação atual | Próximo passo |
|---|---|---|---|
| Fotos reais piores que as sintéticas | acurácia menor, mais "atenção" | confirmação obrigatória; recusa de ilegível | rodar `/eval/real` com fotos autorizadas |
| Nome/endereço sem rótulo vazar ao LLM | dado pessoal ao provedor | redação + 2ª varredura; minimização | modelo de NER local (avaliar) ou não enviar texto livre |
| Conteúdo jurídico sem revisão profissional | orientação imprecisa | aviso em cada afirmação; `a_verificar` bloqueado | revisão com advogado/despachante |
| Golpe com boleto "válido" de outro beneficiário | pagamento indevido | o app diz que DV não prova o emissor e orienta conferir no banco | não tem solução técnica no app (dado do banco) |
| Cota do plano gratuito | modo de regras | fallback com aviso | plano pago |
| Especificações mudarem (FEBRABAN, CONTRAN) | cálculo desatualizado | fontes com data; `KB_STALE_DAYS` | revisão periódica |

## 10. Recomendação de provedor

**Para produção: plano pago, com o provedor que o jurídico aprovar; tecnicamente, o Gemini `gemini-3.5-flash-lite` pago é a
opção medida e suficiente para a Fase 1.** Fundamentos:

- Na multa, com regras primeiro, o Gemini levou a acurácia de 79,7% (só regras) para 95,8%, sem erro silencioso, por US$ 0,0026 por documento.
- Boleto e guia não usam LLM; o genérico usa 1,93 chamada e US$ 0,00095 por documento, com 0 afirmação sem sustentação e 0 obediência a injeção.
- O app é independente de provedor: trocar para Anthropic é configuração (`LLM_PROVIDER=anthropic` + modelo + chave), sem mudar
  código — mas **exige medir antes** (`npm run eval:a` e `eval:plugins:a`), porque nada da variante C foi medido.
- O plano gratuito **não deve** ser usado com documentos reais (seção 8, item 1).

## 11. Proposta da Fase 2

| Item | Escopo | Esforço relativo | Depende de base curada? |
|---|---|---|---|
| NF-e (DANFE e XML) | chave de 44 dígitos (módulo 11), UF/CNPJ da chave × emitente, soma dos itens × total; XML com parser seguro (sem DTD/XXE) | médio | não (VERDE) |
| NFS-e padrão nacional | leiaute nacional; o resto como CINZA | médio | não |
| DAS e DARF como plugins próprios | campos e aritmética (principal + multa + juros = total, sem calcular) | baixo (o código de arrecadação já existe) | sim: o que é e onde emitir guia atualizada; tabela de códigos de receita (contador) |
| Ofício de órgão público | prazos **escritos** no documento, nunca calculados | médio | sim (advogado) |
| Pix no boleto | decodificar o BR Code (EMV) e mostrar só o que ele declara | baixo | não, mas confirmar o Manual do BR Code do BCB antes |
| Eval com fotos reais autorizadas | `/eval/real`, fora do git | baixo | — |
| Revisão humana da base | aprovar/reprovar as 39 entradas | — (humano) | — |
| Leitor de tela real e teste com usuários | acessibilidade além do axe | baixo | — |

Ordem sugerida: revisão humana da base → fotos reais → NF-e → DAS/DARF → ofício. Plugins VERMELHOS (demonstrações contábeis)
ficam para a Fase 3, com contador.

**Fim da Etapa D. Paro aqui (checkpoint D) e aguardo aprovação.**

# Plano — expansão para plataforma de documentos e independência de provedor

- Data: 2026-11-25. Base: [`auditoria.md`](auditoria.md) e [`baseline.md`](baseline.md).
- Branch: `gemini-plano-gratuito` (nunca `main`). Um commit por etapa lógica, com lint, typecheck e testes verdes.
- Já feito na Etapa 0: correções graves (`47af4ab`) e rebaixamento de 2 entradas da base (`0017183`).

## Ordem das mudanças

### Etapa B — camada de provedor e correções (termina no checkpoint B)

| # | Mudança | Arquivos principais |
|---|---|---|
| B1 | **Configuração única** validada com Zod na inicialização: `LLM_PROVIDER`, `LLM_ENV`, `LLM_MODEL_CLASSIFY/EXTRACT/EXPLAIN`, chaves por provedor, `LLM_RATE_LIMIT_RPM`, `LLM_DAILY_BUDGET`, `LLM_TIMEOUT_MS`, `DOC_TIME_BUDGET_MS`, `MAX_UPLOAD_MB`, `MAX_PAGES`, `OCR_MIN_CONFIDENCE`, `KB_STALE_DAYS`, `FEATURE_*`. Os nomes `GEMINI_*` continuam aceitos por um ciclo, com aviso de obsoleto. `.env.example` comentado. `config/pricing.json` com preços **consultados nas páginas oficiais no momento** (Gemini e Anthropic), com `consultado_em` e `fonte`; `null` quando não der para confirmar | `lib/config/*`, `config/pricing.json` |
| B2 | **`LLMProvider`** (interface da seção 5.1) com tipo `MaskedText` que só a redação produz; `usage()` com chamadas e tokens. `GeminiProvider` (o código atual, sem regressão), `NoneProvider` (o heurístico atual), `AnthropicProvider` (`@anthropic-ai/sdk`, `messages.parse` + `zodOutputFormat`, repetições do SDK desligadas, erros tipados incluindo 529, tratamento de `refusal`). Regra de ESLint proibindo importar SDK de provedor fora de `lib/providers/` | `lib/providers/*`, `lib/llm/*` (vira adaptador), `eslint.config.mjs` |
| B3 | **Resiliência compartilhada**: orçamento de tempo por documento (`DOC_TIME_BUDGET_MS`) passado como prazo final a cada chamada; backoff com teto de latência (nunca espera além do orçamento); orçamento diário de chamadas (`LLM_DAILY_BUDGET`); contagem de tokens. Estourou → modo de regras com aviso | `lib/providers/resiliencia.ts` |
| B4 | **Problema a (ilegível em segundos)**: OCR de sondagem em resolução reduzida primeiro; se a confiança ficar abaixo de `OCR_MIN_CONFIDENCE`, recusa na hora com dicas de foto; timeout por etapa; teto total por documento. **Problema d**: correção de inclinação (*deskew*) e binarização adaptativa (Sauvola) implementadas sobre os pixels do sharp, **sem dependência nova**; dicas de captura na tela de envio | `lib/pipeline/ocr.ts`, `components/Envio.tsx` |
| B5 | **Redação (seção 7)**: tokens estáveis (`[CPF_1]`, `[NOME_1]`) com mapa só em memória; segunda varredura de padrões residuais; *fail-closed* explícito (erro ou resíduo → não chama o provedor, usa o modo de regras); ≥ 100 casos de teste sintéticos; taxa real de nomes e endereços não detectados no relatório | `lib/pipeline/redact.ts`, `tests/redact-*.test.ts` |
| B6 | **Guarda de ambiente (seção 5.5)**: `LLM_ENV=test` exige que o usuário declare, na tela, que o documento é fictício ou autorizado, e mostra uma faixa "modo de teste"; `LLM_ENV=production` só inicia com `LEGAL_APPROVED=true` e provedor marcado como pago | `lib/config`, `app/`, `components/` |
| B7 | **Prompt injection**: documento rotulado como dado não confiável no prompt; casos maliciosos no eval e em testes (meta: zero obediência) | `lib/llm/prompts.ts`, `eval/` |
| B8 | **Problema b (503)**: coberto por B3. **Problema c (cartas sem rótulos)**: na multa, o LLM vira 2ª tentativa só para os campos que as regras deixam vazios ou incertos (ver pergunta 2) | `lib/pipeline/*` |
| B9 | **Segurança**: rate limit por IP em memória; limite de corpo real (inclusive sem `Content-Length`); CSP restritiva, `frame-ancestors`, HSTS em produção; CORS restrito; teste de que o bundle do cliente não contém segredos; `npm audit fix` nas dependências de desenvolvimento | `middleware`/rotas, `next.config.ts`, `tests/` |
| B10 | **Avaliação**: tokens, custo estimado, p50/p95 e tempo de recusa no relatório; configurações (A) `none`, (B) Gemini, (C) Anthropic se houver chave | `eval/run.ts` |

**Checkpoint B**: prova de não regressão contra `baseline.md` (mesmos 36 casos), latência sob 503 simulado, ilegível recusado dentro do orçamento.

### Etapa C — base de conhecimento e multa como plugin (termina no checkpoint C)

| # | Mudança |
|---|---|
| C1 | **Base (seção 8)**: migração para `knowledge/<dominio>/`, ids com namespace e tabela de aliases, `verificado` → `verificado_fonte`, `reprovada` bloqueia, vigência, revisor. Verificação no CI: id duplicado, URL ausente, vigência vencida (falha); verificação antiga (aviso, `KB_STALE_DAYS`). Aviso "conteúdo ainda não revisado por profissional" junto de **cada** afirmação |
| C2 | **Pesquisa das 9 pendências** nas fontes oficiais (Planalto, CONTRAN/Senatran): texto proposto com citação exata, URL e data, **tudo continua `a_verificar`**. Gera `docs/pacote_revisao.md` com perguntas objetivas para advogado/despachante. Nada é promovido sem fonte confirmada nesta sessão; nada vira "aprovada" |
| C3 | **Arquitetura de plugins (seção 9)**: `DocumentPlugin`, registry, pipeline genérico (detectType → parse → barcode → redact → classify por sinais → extract → validate → confirmação → deadlines → retrieve → explain → verify → render), estado imutável por requisição, plugin `generico` como destino padrão |
| C4 | **Multa como plugin**, sem mudar o comportamento observável. *(Alterado em 2026-11-26: o formato `afirmacoes[{texto, tipo, ref}]` passou para a Etapa D, junto com o plugin genérico — mudar prompt, schema e tela da explicação violaria "sem mudar o comportamento observável" da seção 12.1.)* |

**Checkpoint C**: métricas iguais ou melhores que a linha de base. Se divergir, paro e reporto.

### Etapa D — Fase 1 (termina no checkpoint D)

| # | Mudança |
|---|---|
| D1 | `boleto_bancario` (VERDE): especificação FEBRABAN/BCB consultada; linha digitável ↔ código de barras, DVs, fator de vencimento (incluindo o reinício da contagem), valor; leitura do código de barras da imagem; achados como fatos |
| D2 | `guia_arrecadacao` (VERDE/AMARELO): código de arrecadação (segmento, identificador de valor, módulo 10/11), tipo por sinais, sem juros nem multa de mora |
| D3 | `generico` (CINZA): resumo com trecho literal em cada afirmação e selo de baixa confiabilidade |
| D4 | Stubs documentados: `nfe_danfe`, `nfse`, `das`, `darf`, `gps`, `fgts`, `orgao_publico_oficio`, `demonstracao_contabil_descritiva` |
| D5 | UI: colar linha digitável, etapas visíveis no processamento, selo de risco, todos os estados de erro da seção 13, "refazer com outra foto", acessibilidade verificada |
| D6 | Avaliação por plugin (≥ 30 sintéticos cada, com casos adversos), `/eval/real` no `.gitignore`, A × B × C com custo e projeção mensal; E2E; CI; documentação e runbook; `docs/relatorio_final.md` |

## Dependências novas propostas

Cada uma será justificada (motivo, alternativa, licença, manutenção) no commit que a introduzir, com `npm audit` depois.

| Pacote | Para quê | Licença (a confirmar) | Alternativa |
|---|---|---|---|
| `@anthropic-ai/sdk` | AnthropicProvider (B2) | MIT | HTTP manual (desaconselhado pela própria Anthropic) |
| `fast-check` | testes *property-based* dos DVs (D1/D2) | MIT | gerar casos à mão |
| `@playwright/test` | E2E mobile (D6); baixa navegadores (~centenas de MB) | Apache-2.0 | testes de componente sem navegador |
| leitor de código de barras em imagem (`zxing-wasm` ou `@zxing/library`) | boleto e guia (D1/D2) | a pesquisar | só linha digitável (impressa ou digitada) |

Sem dependência nova para: deskew e binarização adaptativa (sobre o sharp), rate limit, CSP, parser de configuração.

## Riscos de regressão e mitigações

| Risco | Mitigação |
|---|---|
| Refatorar a multa para plugin muda resultados | os 36 casos e os 97 testes rodam a cada commit; checkpoint C exige igual ou melhor; comparação campo a campo como na Etapa 0 |
| Regras primeiro na multa pode baixar a acurácia (hoje: regras 79%, Gemini 95%) | LLM só para campos vazios ou incertos; medir as duas ordens; manter a que não regride (pergunta 2) |
| Tokens estáveis (`[CPF_1]`) mudam o texto enviado e o cache | incrementar a versão dos prompts; refazer a variante A |
| OCR com sondagem rápida recusa documento legível | limiar calibrado nos 36 casos; recusa indevida tem que ficar 0/29 |
| Guarda de ambiente bloqueia o uso local | padrão `LLM_ENV=test` com a declaração na tela; documentar |
| Cota gratuita do Gemini acaba no meio da avaliação | checkpoint retomável; rodar A em subconjuntos quando precisar |
| Rate limit por IP atrapalha o eval | o eval chama o pipeline direto, não as rotas |
| Especificações de boleto e arrecadação mudam | consultar a versão vigente e validar contra exemplos públicos antes de implementar |

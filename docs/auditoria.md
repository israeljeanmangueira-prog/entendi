# Auditoria do Entendi — Etapa 0

- Data: 2026-11-25
- Commit auditado: `b03b6b9` (branch `gemini-plano-gratuito`)
- Escopo: estado atual antes da expansão para plataforma de documentos e da independência de provedor.
- Linha de base numérica: [`baseline.md`](baseline.md). Plano: [`plano.md`](plano.md).

---

## 1. Mapa do repositório

### Stack e versões

| Item | Versão | Observação |
|---|---|---|
| Node.js | 26.13.1 | testado no Windows 11 |
| Next.js | 16.4.6 (App Router, Turbopack) | `AGENTS.md` avisa que esta versão tem mudanças incompatíveis com versões antigas |
| React / React DOM | 19.3.0 | |
| TypeScript | ^5 | `tsc --noEmit` no `npm run check` |
| Tailwind | 4.3.3 | |
| Zod | ^4.6.7 | schemas em `lib/schemas` e na base; gera o JSON Schema enviado ao Gemini |
| `@google/genai` | 3.6.1 (fixo) | **único SDK de LLM instalado**. O `@anthropic-ai/sdk` foi removido no commit `61182a8` |
| tesseract.js + `@tesseract.js-data/por` | ^7.0.0 / ^1.0.0 | OCR local, modelo `por` dentro de `node_modules` |
| sharp | ^0.35.5 | pré-processamento de imagem |
| unpdf + `@napi-rs/canvas` | ^2.1.0 / ^1.1.1 | texto de PDF e rasterização de PDF escaneado |
| yaml | ^2.9.1 | base de conhecimento |
| Vitest | ^5.1.0 | lançado por `scripts/vitest.mjs` (contorna falha do Vitest 5.1 no Windows com drive minúsculo) |
| tsx | ^4.23.15 | scripts de avaliação |
| pdf-lib (dev) | ^1.17.1 | só no gerador de casos sintéticos |

### Pastas

| Pasta | Conteúdo |
|---|---|
| `app/` | `page.tsx` (cliente, máquina de estados envio → lendo → confirmar → resultado), `layout.tsx`, `api/analisar/route.ts`, `api/explicar/route.ts` |
| `components/` | `Envio.tsx`, `Confirmacao.tsx`, `Resultado.tsx`, `comum.tsx` (AlertaGolpe, Botao, Secao, AvisoModoSimples) |
| `lib/pipeline/` | `ingest`, `ocr`, `redact`, `extract`, `validate`, `validadores`, `deadlines`, `explicar`, `verifyClaims`, `analisar` (orquestra) |
| `lib/llm/` | `gemini` (SDK), `heuristico` (regex/templates), `comFallback`, `resiliencia`, `cache`, `uso`, `config`, `prompts`, `tipos`, `index` |
| `lib/calendar/` | `datas` (aritmética de dia civil), `feriados` (nacionais da base + Páscoa) |
| `lib/knowledge/` | `base.ts` (carregador e schema Zod) |
| `lib/schemas/` | todos os schemas Zod |
| `knowledge/` | `multas.yaml` (21 entradas), `geral.yaml` (8 entradas) |
| `eval/` | `gerador/gerar.ts` (36 casos sintéticos), `casos/` (imagens, PDFs, `gabarito.json`), `run.ts`, `resultados/` |
| `tests/` | 6 arquivos, 97 testes |
| `scripts/` | `vitest.mjs`, `revisar-base.ts` |

### Scripts (`package.json`)

`dev`, `build`, `start`, `lint`, `typecheck`, `test`, `test:watch`, `check` (lint + typecheck + test),
`eval:gerar`, `eval` (variante B), `eval:a` (Gemini), `eval:comparar`, `base:revisar`.
**Não há** script de auditoria de dependências, de build no check, nem CI configurado no repositório.

### Variáveis de ambiente (todas lidas só no servidor)

| Variável | Onde | Observação |
|---|---|---|
| `LLM_PROVIDER` | `lib/llm/index.ts` | `gemini` (padrão) ou `heuristico` |
| `GEMINI_API_KEY`, `GEMINI_MODEL_EXTRACT`, `GEMINI_MODEL_EXPLAIN`, `GEMINI_TIER` | `lib/llm/config.ts` | nomes específicos do provedor (o pedido quer `LLM_MODEL_*`) |
| `GEMINI_RPM`, `GEMINI_RPD`, `GEMINI_RPM_EXPLAIN`, `GEMINI_RPD_EXPLAIN` | idem | limites por modelo |
| `GEMINI_TIMEOUT_MS`, `GEMINI_MAX_TENTATIVAS`, `GEMINI_ESPERA_MAXIMA_MS`, `GEMINI_CIRCUITO_*`, `GEMINI_MAX_CHARS_ENTRADA`, `GEMINI_CLASSIFICAR_E_EXTRAIR_JUNTOS`, `GEMINI_CACHE_*` | idem | resiliência |
| `ENTENDI_OCR_TIMEOUT_MS`, `ENTENDI_OCR_ORCAMENTO_MS` | `lib/pipeline/ocr.ts` | lidos com `Number(...)` sem validação Zod |
| `ENTENDI_KNOWLEDGE_DIR` | `lib/knowledge/base.ts` | pasta alternativa da base |
| `ENTENDI_SILENT_LOG`, `NODE_ENV` | `lib/log.ts` | silencia logs |

Não existe nenhuma variável `NEXT_PUBLIC_*`: nada de configuração vai para o bundle do cliente. Não há teste automatizado que garanta isso.

---

## 2. Pipeline atual, módulo por módulo

| Etapa | Arquivo | Entrada → saída | Determinística |
|---|---|---|---|
| ingest | `lib/pipeline/ingest.ts` | `Uint8Array` → `{tipo: jpeg/png/pdf, bytes}` ou erro. Magic bytes; máx. 10 MB | sim |
| ocr | `lib/pipeline/ocr.ts` | bytes → `{texto, confianca, metodo, linhas[{texto, confianca, bbox}], variante}`. PDF com texto via unpdf; imagem e PDF escaneado via tesseract; variantes (binarização, rotações) se confiança < 0,7; timeout 45 s por leitura; orçamento 60 s para variantes; máx. 4 páginas | sim |
| redact | `lib/pipeline/redact.ts` | texto → `{texto mascarado, contagem}` | sim |
| classify + extract | `lib/pipeline/analisar.ts` + `ClienteLLM` | texto mascarado → `ClassificacaoLLM` e `ExtracaoLLM` (uma chamada combinada ou duas). Pré-checagem de legibilidade em código (< 40 letras ou confiança < 0,3 → ilegível) | não |
| normalização | `lib/pipeline/extract.ts` | `ExtracaoLLM` → `CamposNormalizados` (datas ISO e centavos **em código**; confere se o trecho citado existe; rebaixa pela qualidade do OCR) | sim |
| validate | `lib/pipeline/validate.ts` + `validadores.ts` | campos → status (ok, baixa_confianca, inconsistente, ausente) + alertas da base | sim |
| confirmação | `components/Confirmacao.tsx` | o usuário corrige → `CamposConfirmados` (Zod strict em `/api/explicar`) | — |
| deadlines | `lib/pipeline/deadlines.ts` + `lib/calendar/*` | confirmados + base → `Prazo[]` e `ValorCalculado[]` com fórmula e `base_ids` | sim |
| retrieve | `lib/knowledge/base.ts` (`recuperarParaExplicacao`) | tipo + código → entradas verificadas | sim |
| explain | `lib/pipeline/explicar.ts` + `ClienteLLM` | caso + trechos → `ExplicacaoLLM` (afirmações com `base_ids`) | não |
| verify | `lib/pipeline/verifyClaims.ts` | rejeita afirmação sem id válido, com número ou referência legal sem fonte, ou com imperativo; 1 nova tentativa; senão omite | sim |
| render | `components/Resultado.tsx` | resposta → tela, copiar resumo, imprimir | — |

O estado entre etapas é passado por valor dentro de uma requisição; nada é gravado. O servidor mantém em memória apenas o cache de respostas do LLM, o limitador, o circuito e o contador de uso.

### Pontos acoplados a "multa de trânsito" (precisarão ser generalizados)

| Local | Acoplamento |
|---|---|
| `lib/schemas/index.ts` | `TipoDocumento` (autuacao/penalidade), `ExtracaoLLM`, `NOMES_CAMPOS`, `CamposConfirmados`, `ClassificacaoLLM.tipo`, `RespostaAnalisar.tipo`, `Explicacao` (seções fixas) |
| `lib/llm/prompts.ts` | os 4 prompts falam de notificação de trânsito |
| `lib/llm/heuristico.ts` | regex de títulos e rótulos de multa; ids fixos da base nos templates |
| `lib/pipeline/analisar.ts` | categorias de classificação, mensagens, comparação extração × classificação |
| `lib/pipeline/extract.ts`, `validate.ts`, `validadores.ts` | código de infração, tabela de valores, regras de prazo |
| `lib/pipeline/deadlines.ts`, `explicar.ts` | regras e `caso` da multa; ids `orient-*` e `ctb-*` fixos |
| `lib/knowledge/base.ts` | `aplica_a.tipo_documento` e `codigos_infracao` |
| `components/Confirmacao.tsx`, `Resultado.tsx`, `app/page.tsx` | rótulos, ordem de campos, textos e montagem do resumo |
| `eval/gerador`, `eval/run.ts` | gabarito e comparação por campo da multa |

---

## 3. Pontos ligados ao Gemini

| O quê | Onde |
|---|---|
| Import do SDK | **só** `lib/llm/gemini.ts` (`GoogleGenAI`, `models.generateContent`) |
| Montagem de prompts | `lib/llm/prompts.ts` (sistema e entradas, versão `PROMPTS_VERSAO`) |
| Interpretação da resposta | `lib/llm/gemini.ts` → `chamar()`: `JSON.parse` + `schema.safeParse` (Zod), `finishReason === MAX_TOKENS`, `promptFeedback.blockReason` |
| Erros, cota e timeout | `lib/llm/resiliencia.ts` (`classificarFalha`: 429 por minuto × cota diária pelo texto `PerDay`, 5xx, 408, rede; `comTimeout`; `CircuitBreaker`; `LimitadorTaxa`); `lib/llm/gemini.ts` (laço de novas tentativas); `lib/llm/comFallback.ts` (cai no heurístico) |
| Definição do modelo | `GEMINI_MODEL_EXTRACT` / `GEMINI_MODEL_EXPLAIN` em `lib/llm/config.ts`; nenhum ID fixo no código |
| Acoplamento fora de `lib/llm` | `eval/run.ts` importa `criarClienteGemini` e `transporteSdk` diretamente; `lib/pipeline/analisar.ts` lê `lerConfigGemini()` para decidir a chamada combinada |

A interface `ClienteLLM` (`lib/llm/tipos.ts`) já isola o pipeline do SDK, mas tem um método por operação da multa (`classificar`, `extrair`, `classificarEExtrair`, `explicar`) com schemas fixos, e não expõe tokens. É a base para o `LLMProvider` genérico.

---

## 4. Redação de PII

### Cobertura atual

| Entidade | Como | Validador |
|---|---|---|
| CPF | formatado (mesmo com DV inválido), separadores trocados pelo OCR, sem pontuação | DV (para rotular o tipo) |
| CNPJ | formatado ou 14 dígitos | DV |
| CNH, RENAVAM | 11 dígitos | DV (rotula; mascara de qualquer forma) |
| Qualquer sequência de 9 a 14 dígitos | `[NUMERO]` | — |
| Placa | antiga e Mercosul, maiúsculas e minúsculas | — |
| CEP, e-mail, telefone | regex | — |
| Chave Pix aleatória (UUID), agência/conta, processo CNJ | regex (adicionados nesta auditoria) | — |
| Nome | rótulos (Nome, Proprietário, Condutor...), gatilhos de carta (Prezado, Sr.), linhas em CAIXA ALTA com cara de nome | heurística |
| Endereço | rótulos (Endereço, Logradouro, Bairro...), "residente em..." | heurística |
| RG | só com rótulo | — |
| CNPJ de MEI / empresário individual | mascarado como qualquer CNPJ | — |

Tokens: hoje são `[CPF]`, `[NOME]`, `[ENDERECO]`... **sem número estável** (`[CPF_1]`) e sem mapa de volta. O pedido exige tokens estáveis.

### Comportamento em caso de falha

- Se `redigir()` lançar exceção, ela se propaga até a rota, que responde erro 500 **sem chamar o LLM**. Na prática é fechado (*fail-closed*), mas por acidente, e o usuário recebe "algo deu errado" em vez do modo de regras.
- **Não existe segunda varredura** sobre o texto mascarado procurando padrões residuais antes de enviar.
- **Não existe limite de tamanho para verificação**: o texto é cortado em `GEMINI_MAX_CHARS_ENTRADA` (6.000 caracteres) depois da redação, não antes.

### Sondagem com 24 amostras sintéticas (antes das correções)

| Resultado | Amostras |
|---|---|
| Vazamento completo (5) | CPF quebrado em duas linhas (sobrava "247-25"); placa em minúsculas; agência e conta; nome em minúsculas sem rótulo; endereço sem rótulo |
| Vazamento parcial (2) | chave Pix aleatória (só o final mascarado); número de processo CNJ (sobrava ".26.0100") |
| Mascarados corretamente (17) | CPF formatado, sem pontuação, com O no lugar de 0, com espaços; CNPJ; e-mail; 3 formatos de telefone; placa com l no lugar de 1; RG com e sem rótulo; nome rotulado; nome em caixa alta sem rótulo; endereço rotulado; CEP com e sem hífen |

Os 5 vazamentos estruturados foram corrigidos nesta etapa (ver seção 8). **Nome e endereço sem rótulo e em minúsculas continuam vazando**: é limitação conhecida da redação por regex.

### Avaliação (36 casos sintéticos)

0 de 234 itens de PII no texto enviado, nas variantes A e B. Os casos são do nosso próprio gerador, então esse número é otimista.

---

## 5. Base de conhecimento

### Schema atual × schema alvo (seção 8 do pedido)

| Campo alvo | Hoje | Migração |
|---|---|---|
| `id` namespaced (`transito.defesa_autuacao.prazo`) | `ctb-281a-defesa-previa-prazo-minimo` (sem namespace, regex `^[a-z0-9-]+$`) | novo id + tabela de aliases para os ids antigos |
| `dominio`, `topico` | não existem (implícito: trânsito) | preencher `dominio: transito` |
| `texto` | `texto` | igual |
| `condicoes` | `aplica_a` (`tipo_documento`, `codigos_infracao`) | mapear |
| `fonte.titulo`, `fonte.url`, `fonte.trecho_referencia` | `fonte` (string), `referencia`, `texto_fonte` | mapear; `texto_fonte` vira citação literal |
| `data_verificacao` | igual | igual |
| `vigencia_inicio`, `vigencia_fim` | não existem | `vigencia_inicio` a pesquisar; `vigencia_fim: null` |
| `status: a_verificar / verificado_fonte` | `a_verificar / verificado` | `verificado` → `verificado_fonte` |
| `revisao_humana: pendente / aprovada / reprovada` | `pendente / aprovada` | acrescentar `reprovada` (bloqueia) |
| `revisado_por`, `data_revisao` | não existem | `null` |
| `notas` | `todo` | mapear |
| — | `natureza`, `uso`, `dados` | **manter** (o código usa `dados` nas regras de prazo e valor) |
| Pasta `/knowledge/<dominio>/` | `/knowledge/*.yaml` | mover para `knowledge/transito/` e `knowledge/geral/` |

O carregador já falha ao iniciar com entrada inválida. Não há verificação de id duplicado, vigência vencida nem idade da verificação no CI (só o script manual `base:revisar`, com 180 dias fixos).

### Situação após esta auditoria

| Status | Quantidade |
|---|---|
| `verificado` (com fonte oficial e `texto_fonte`) | 20 |
| `a_verificar` | 9: as 7 pendências conhecidas + as 2 rebaixadas agora |
| `revisao_humana: aprovada` | **0** (todas pendentes) |

Rebaixadas nesta auditoria, por dúvida sobre a contagem do prazo: `ctb-281-expedicao-30-dias` (desliga o alerta "emissão distante da infração") e `ctb-288-segunda-instancia`.

Pendentes desde antes: `contran-918-prazos-processo`, `prazo-prorrogacao-dia-util`, `contagem-dias-corridos-ou-uteis`, `ctb-284-sne-60`, `tabela-codigos-enquadramento`, `multiplicadores-multa`, `desconto-na-fase-de-autuacao`.

A UI já diz "revisão pendente" quando alguma fonte usada não está aprovada, mas como aviso geral (`revisao_pendente`), **não junto de cada afirmação** como o pedido exige.

---

## 6. Testes e avaliação

### Testes (97, Vitest)

| Arquivo | Testes | Cobre |
|---|---|---|
| `gemini.test.ts` | 26 | config, classificação de erros, backoff, limitador (minuto, dia, virada no Pacífico), circuito, cache, cliente Gemini com transporte simulado (429, cota diária, timeout, 5xx, 400, JSON inválido, `MAX_TOKENS`, cache, configuração, limite de tamanho, limites por modelo), fallback (pipeline e explicação sem cota) |
| `prazos.test.ts` | 17 | datas, feriados, Páscoa, dias úteis, fim de semana, prazo vencido |
| `redact.test.ts` | 17 | CPF, CNPJ, CNH, RENAVAM, placa, rótulos, caixa alta, falsos positivos |
| `validadores.test.ts` | 16 | DVs, código, valor, regras, alertas, rebaixamento pela qualidade do OCR |
| `verifyClaims.test.ts` | 11 | ids, números, referências legais, imperativos, LLM "mentiroso", sem cobertura |
| `correcoes-graves.test.ts` | 10 | as correções desta auditoria |

**Falta:** testes de integração das rotas HTTP; E2E (nenhum); testes *property-based*; os ≥ 100 casos de PII; prompt injection (nenhum caso); guarda de ambiente (não existe); orçamento de tempo por documento (não existe); teste de que o bundle do cliente não contém segredos; teste de carga e limite de corpo.

### Avaliação (`eval/`)

36 casos sintéticos (29 notificações e 7 que devem ser recusadas), gabarito, script retomável com checkpoint, variantes B (regras) e A (Gemini, combinada e separada), comparação. Métricas: acurácia por campo, campos para conferência, erro silencioso, recusa correta e indevida, inconsistências de data, vazamento de PII, verificador, chamadas por documento e tempo.

**Falta:** latência p50/p95 no relatório (calculada à parte em `baseline.md`); tokens e custo por documento; prompt injection; adulteração de DV; conjunto real autorizado (`/eval/real`); um conjunto por plugin.

---

## 7. Segurança

| Item | Situação | Severidade |
|---|---|---|
| Validação de upload | magic bytes (JPG, PNG, PDF); 10 MB; até 4 páginas de PDF | ok |
| Limite de corpo | `/api/analisar` confere o `Content-Length`, mas **sem esse cabeçalho (envio *chunked*) a checagem é pulada** e `formData()` lê o corpo inteiro na memória. `/api/explicar` não limita o JSON | **média** |
| Dimensão de imagem | sem limite próprio; vale o limite padrão de pixels do sharp | baixa |
| Rate limit por IP | **não existe**. Qualquer um pode esgotar a cota do LLM e ocupar a CPU do OCR | **alta** para uso público; aceitável no teste local |
| CORS | rotas sem cabeçalhos CORS (o navegador bloqueia leitura de outra origem), mas aceitam POST de qualquer origem | média |
| Cabeçalhos | `no-store`, `Referrer-Policy`, `nosniff`, `Permissions-Policy`, `poweredByHeader: false`. **Sem CSP, sem `frame-ancestors`/`X-Frame-Options`, sem HSTS** | média |
| Erros ao usuário | mensagens fixas, sem stack trace | ok |
| Logs | `lib/log.ts` só aceita nome de evento e números; erros sem mensagem; nada do documento | ok |
| Segredos | só no servidor; `.env.local` no `.gitignore`; sem `NEXT_PUBLIC_*`. **Sem teste automático** do bundle | baixa |
| Dependências | `npm audit`: 0 vulnerabilidades em produção; 7 moderadas em dev (cadeia do ESLint via `minimatch`, negação de serviço), com correção disponível | baixa |
| Lockfile | versionado | ok |
| Prompt injection | o texto do documento é delimitado (`<<< >>>`) e a saída é JSON validado; o LLM não tem ferramentas. **O prompt não rotula o texto como dado não confiável, e não há testes** | média |
| Arquivos temporários | nenhum (tudo em memória) | ok |
| Cache em memória | guarda saídas do LLM (texto mascarado) por até 1 h | baixa |

---

## 8. Violações dos princípios da seção 4, por severidade

### Alta: corrigidas nesta etapa (commit separado, com teste que reproduz antes e passa depois)

1. **PII chegava ao LLM pelos campos confirmados** (princípio 5). Em `/api/explicar`, os campos que o usuário confirma ou corrige na tela (local, descrição, órgão) iam para o LLM sem redação. Um CPF, nome ou e-mail digitado era enviado.
   Correção: `explicarCaso` mascara todos os valores do caso antes da chamada.
2. **O LLM podia apresentar uma data inventada** (princípio 1). O verificador conferia "10/11/2026" como três números separados. Se 10, 11 e 2026 aparecessem em outras datas do caso, a data inventada passava.
   Correção: datas são conferidas inteiras contra os dados do caso e as fontes.
3. **PII estruturada escapava da redação** (princípio 5): CPF quebrado em duas linhas, placa em minúsculas, agência e conta, chave Pix aleatória e número de processo.
   Correção: regras novas na redação, com testes de que datas, valores, códigos e km continuam intactos.

Também nesta etapa, a pedido da seção 8: as 2 entradas da base com dúvida sobre contagem de prazo foram rebaixadas para `a_verificar`.

### Média: no plano

4. **A redação não é *fail-closed* de forma explícita** (princípio 5): não há segunda varredura de padrões residuais, e uma falha vira erro 500 em vez do modo de regras.
5. **Nome e endereço sem rótulo vazam** (princípio 5): limitação conhecida; o pedido aceita reportar a taxa.
6. **Nenhuma trava de ambiente** (seção 5.5): o app roda no plano gratuito com qualquer documento; o aviso está só no log do servidor.
7. **Sem orçamento de tempo por documento** (problemas a e b): documento ilegível leva de 46 s a 324 s para ser recusado, e o p95 com o Gemini fica entre 128 e 137 s.
8. **Sem rate limit por IP, sem CSP e com limite de corpo contornável** (seção 13).
9. **Prompt injection sem rótulo explícito de "dado não confiável" e sem testes** (princípio 6).
10. **Aviso de "conteúdo não revisado" é geral**, não junto de cada afirmação (seção 8).

### Baixa

11. Variáveis de OCR lidas sem validação Zod.
12. O eval importa o SDK do Gemini diretamente.
13. 7 vulnerabilidades moderadas em dependências de desenvolvimento.

### Verificados e sem violação

- **Logs sem conteúdo do documento** (princípio 5): `lib/log.ts` usa lista de permitidos; as rotas não registram mensagens de erro.
- **LLM não calcula prazos nem valores** (princípio 1): datas e valores extraídos são texto copiado e convertidos em código; prazos, dias úteis e o valor com 80% são calculados em `deadlines.ts`. O único furo era o do verificador, item 2.
- **LLM não cita lei de memória** (princípio 2): o verificador rejeita referência legal ausente do trecho citado.
- **Sem recomendações** (princípio 4): o prompt proíbe, e o verificador rejeita imperativos.
- **Imagem nunca enviada ao LLM**: o modo de imagem tarjada foi removido.
- **Alerta anti-golpe** (princípio 7): sempre visível na tela inicial e no resultado.

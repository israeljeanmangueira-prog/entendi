# Entendi (nome provisório)

MVP de um app web que recebe a **foto ou o PDF de uma notificação de multa de trânsito** e devolve, em linguagem simples:
o que é o documento, os dados lidos (confirmados pelo usuário), os **prazos calculados em código**, as opções que a lei descreve
e **a fonte de cada afirmação**.

> O Entendi não é orientação jurídica. Ele nunca diz "pague" ou "recorra".

O modelo de linguagem é o **Gemini** (Google AI Studio), chamado só no servidor e só com texto **já mascarado**.
Sem Gemini (sem chave, sem cota ou fora do ar), o app continua funcionando com um modo de regras (regex e textos da base).

## ⚠️ Plano gratuito do Gemini: leia antes de usar

Conferido em 2026-11-25 em [aistudio.google.com/docs/pricing](https://aistudio.google.com/docs/pricing) e nos [termos](https://aistudio.google.com/docs/terms) (vigentes desde 23/03/2026):

- No plano gratuito, **o Google pode usar o conteúdo enviado e as respostas para melhorar seus produtos**, e **revisores humanos podem ler** esse conteúdo. Os termos pedem para não enviar informação sensível, confidencial ou pessoal.
- No plano pago, o Google diz que não usa prompts nem respostas para melhorar seus produtos.
- Os termos só permitem o plano pago para apps usados por pessoas no Espaço Econômico Europeu, Reino Unido ou Suíça.
- Os termos descrevem os serviços como destinados a uso profissional/comercial, "not for consumer use", e exigem 18 anos ou mais. Como o Entendi atende o consumidor final, **a adequação do uso precisa ser avaliada por quem responde pelo produto** (de preferência com um advogado).

Por isso:

1. **Com `GEMINI_TIER=free`, use somente documentos sintéticos** (como os de [`eval/casos/`](eval/casos/)). O app mostra esse aviso no log do servidor ao iniciar, e ele também aparece no código ([`lib/llm/config.ts`](lib/llm/config.ts), [`lib/llm/gemini.ts`](lib/llm/gemini.ts)) e no `.env.example`.
2. **Para uso público real, migre para o plano pago** (ver "Como migrar para o plano pago").
3. Mesmo no plano pago, o app só envia texto com dados pessoais mascarados. Nunca envia a imagem, nem o texto original do OCR.

## Princípios (e onde cada um está no código)

| Princípio | Onde |
|---|---|
| O LLM nunca calcula datas/prazos | [`lib/pipeline/deadlines.ts`](lib/pipeline/deadlines.ts), [`lib/calendar/`](lib/calendar/) (o LLM só recebe os resultados prontos) |
| O LLM só usa a base curada | [`knowledge/*.yaml`](knowledge/), [`lib/knowledge/base.ts`](lib/knowledge/base.ts), [`lib/pipeline/verifyClaims.ts`](lib/pipeline/verifyClaims.ts) |
| Sem conteúdo jurídico inventado | entradas `a_verificar` nunca chegam ao usuário nem ao cálculo |
| Sem "você deve pagar/recorrer" | prompt + verificador rejeita imperativos e recomendações |
| LGPD | OCR local, [`lib/pipeline/redact.ts`](lib/pipeline/redact.ts) antes de qualquer chamada externa, só texto sai do servidor, nada gravado, [`lib/log.ts`](lib/log.ts) só aceita métricas |
| Alerta anti-golpe | sempre visível na tela inicial e no resultado |
| Não quebrar sem cota | [`lib/llm/comFallback.ts`](lib/llm/comFallback.ts): qualquer falha do Gemini cai no modo de regras, com aviso na tela |

## Como obter a chave no Google AI Studio

1. Entre em [aistudio.google.com](https://aistudio.google.com) com uma conta Google (18 anos ou mais).
2. Abra **Get API key** ([aistudio.google.com/apikey](https://aistudio.google.com/apikey)) e crie uma chave. A chave fica ligada a um projeto do Google Cloud. **Os limites valem por projeto, não por chave.**
3. Veja os limites do seu projeto em [aistudio.google.com/rate-limit](https://aistudio.google.com/rate-limit). A documentação não publica uma tabela fixa para o plano gratuito, e os limites mudam.
4. Escolha os modelos em [aistudio.google.com/docs/models](https://aistudio.google.com/docs/models). Em nov/2026, a página de preços lista no plano gratuito, entre outros, `gemini-3.5-flash-lite`, `gemini-3.6-flash`, `gemini-3.8-flash` e `gemini-4-hydrogen`. Os modelos `gemini-4-carbon`, `-argon` e `-neon` são só do plano pago. Confira antes, porque isso muda.
5. Coloque a chave e os modelos no `.env.local`. **Nunca** faça commit do `.env.local`: ele está no `.gitignore`.

## Como rodar

Requisitos: Node 20+ (testado com Node 26) e npm.

```bash
npm install
cp .env.example .env.local      # preencha GEMINI_API_KEY e GEMINI_MODEL_EXTRACT
npm run dev                      # http://localhost:3000
```

Sem chave de API, dá para testar a interface só com o modo de regras (sem rede):

```bash
LLM_PROVIDER=heuristico npm run dev
```

### Scripts

| Comando | O que faz |
|---|---|
| `npm run check` | lint + typecheck + testes unitários |
| `npm test` | testes (Vitest; o lançador [`scripts/vitest.mjs`](scripts/vitest.mjs) contorna um problema do Vitest 5.1 no Windows com drive em minúscula, ex. `c:\`) |
| `npm run eval:gerar` | gera as notificações sintéticas e o gabarito em `eval/casos/` |
| `npm run eval` | avaliação **variante B**: OCR local + regex/templates, sem rede |
| `npm run eval:a` | avaliação **variante A**: OCR local + Gemini (gasta cota; retomável) |
| `npm run eval:a -- --separado` | variante A com classificar e extrair em chamadas separadas |
| `npm run eval:comparar` | tabela A × B em `eval/resultados/comparacao.md` |
| `npm run base:revisar` | lista entradas `a_verificar`, sem revisão humana e com verificação vencida |

## Variáveis de ambiente

Todas são lidas e validadas com Zod em [`lib/llm/config.ts`](lib/llm/config.ts). Nenhuma chega ao navegador.

| Variável | Padrão | Descrição |
|---|---|---|
| `LLM_PROVIDER` | `gemini` | `gemini` (com fallback para regras) ou `heuristico` (só regras, sem rede). |
| `GEMINI_API_KEY` | — | Chave do AI Studio. Sem ela, o app usa o modo de regras e avisa na tela. |
| `GEMINI_MODEL_EXTRACT` | — | Modelo para classificar e extrair. **Não é fixado no código.** |
| `GEMINI_MODEL_EXPLAIN` | = `EXTRACT` | Modelo para a explicação. |
| `GEMINI_TIER` | `free` | `free` ou `paid`. Em `free`, avisa no log que só documentos sintéticos devem ser usados. |
| `GEMINI_RPM` / `GEMINI_RPD` | `5` / `100` | Limites que o app se impõe (por minuto / por dia). Use valores ≤ aos do seu projeto no AI Studio. A cota diária zera à meia-noite do horário do Pacífico. |
| `GEMINI_RPM_EXPLAIN` / `GEMINI_RPD_EXPLAIN` | = os de cima | Limites do modelo de explicação, quando ele é diferente do de extração. **No Gemini os limites são por modelo**: num projeto gratuito em nov/2026, o `gemini-3.8-flash` tinha 20 pedidos/dia e o `gemini-3.5-flash-lite`, 600. |
| `GEMINI_TIMEOUT_MS` | `30000` | Tempo máximo por chamada. |
| `GEMINI_MAX_TENTATIVAS` | `3` | Tentativas no total para 429 por minuto, 408, 5xx e timeout. |
| `GEMINI_ESPERA_MAXIMA_MS` | `15000` | Quanto uma requisição web espera por vaga no limitador antes de usar o modo de regras. |
| `GEMINI_CIRCUITO_FALHAS` / `GEMINI_CIRCUITO_ABERTO_MS` | `4` / `60000` | Circuit breaker: falhas seguidas para abrir e tempo aberto. |
| `GEMINI_MAX_CHARS_ENTRADA` | `6000` | Tamanho máximo do texto mascarado enviado. |
| `GEMINI_CLASSIFICAR_E_EXTRAIR_JUNTOS` | `true` | Uma chamada para classificar e extrair. Ver a avaliação. |
| `GEMINI_CACHE_ITENS` / `GEMINI_CACHE_TTL_MS` | `200` / 1 h | Cache em memória de respostas (chave = hash do texto mascarado). |
| `ENTENDI_OCR_TIMEOUT_MS` / `ENTENDI_OCR_ORCAMENTO_MS` | `45000` / `60000` | Tempo máximo de OCR por imagem e orçamento para variantes. |
| `ENTENDI_KNOWLEDGE_DIR` | `knowledge/` | Pasta alternativa da base. |

## Como migrar para o plano pago

1. No AI Studio, ative o faturamento (*billing*) no projeto da chave. Veja [aistudio.google.com/docs/pricing](https://aistudio.google.com/docs/pricing) e a página de faturamento ligada a ela.
2. Confira na página de preços que a linha "Used to improve our products" diz **No** para os modelos que você usa.
3. No `.env.local` (ou nas variáveis do servidor), mude `GEMINI_TIER=paid` e ajuste `GEMINI_RPM`/`GEMINI_RPD` aos limites do novo nível.
4. Se quiser, troque os modelos por outros que só existem no plano pago. Nenhum código muda.
5. Antes de abrir ao público: registro da operação de tratamento (LGPD), política de privacidade, revisão jurídica da base (`revisao_humana: aprovada`) e uma nova rodada de `npm run eval:a`.

## Arquitetura

```
Navegador ──POST /api/analisar (arquivo, em memória)──► ingest → ocr (local) → redact → classify+extract* → validate
          ◄── campos + status + alertas (+ aviso se o modo de regras foi usado)
          [tela de confirmação: o usuário corrige os campos]
          ──POST /api/explicar (só campos confirmados, sem PII)──► deadlines → retrieve → explain* → verifyClaims
          ◄── prazos, valores, explicação com fontes ──────
                                     (* = Gemini com texto já mascarado; se falhar, regex/templates)
```

| Etapa | Arquivo | Determinística? |
|---|---|---|
| ingest | `lib/pipeline/ingest.ts`: tipo pelos bytes (JPG/PNG/PDF), máx. 10 MB | sim |
| ocr_extract | `lib/pipeline/ocr.ts`: tesseract.js (`por`, modelo local) com pré-processamento sharp; camada de texto do PDF; PDF escaneado renderizado | sim |
| redact | `lib/pipeline/redact.ts`: rótulos + regex + dígitos verificadores (CPF, CNPJ, CNH, RENAVAM) + nomes em caixa alta perto de rótulos | sim |
| classify + extract | uma chamada ao Gemini com saída JSON (ou duas, com `GEMINI_CLASSIFICAR_E_EXTRAIR_JUNTOS=false`); pré-checagem de legibilidade em código | parcial |
| validate | `validate.ts`: coerência de datas, formato do código, valor × tabela, alertas da base | sim |
| deadlines | `deadlines.ts`: dias corridos e úteis, feriados nacionais da base, Páscoa | sim |
| explain | Gemini com **só** os trechos recuperados; saída JSON com `base_ids` | não |
| verifyClaims | `verifyClaims.ts`: ids válidos, números e referências legais presentes na fonte, sem imperativos; 1 nova tentativa, depois omite | sim |
| render | `app/page.tsx`, `components/` | — |

### Cliente Gemini e resiliência

| Peça | Arquivo | Comportamento |
|---|---|---|
| SDK | [`lib/llm/gemini.ts`](lib/llm/gemini.ts) | `@google/genai` (SDK oficial atual; o antigo `@google/generative-ai` foi descontinuado em 30/11/2025), `models.generateContent` com `responseMimeType: application/json` e `responseJsonSchema` gerado do Zod. Temperatura 0,1. As repetições automáticas do SDK ficam desligadas. |
| Validação | idem | A resposta é revalidada com o mesmo Zod: a API ignora em silêncio restrições como `minLength`. JSON inválido, resposta cortada (`MAX_TOKENS`) ou bloqueada viram erro tratado. |
| Limitador de taxa | [`lib/llm/resiliencia.ts`](lib/llm/resiliencia.ts) | Um por modelo. Janela deslizante de 60 s (`GEMINI_RPM`) + teto diário (`GEMINI_RPD`) que zera à meia-noite do Pacífico. Atende em ordem. |
| Novas tentativas | idem | 429 por minuto, 408, 5xx, timeout e erro de rede: backoff exponencial com jitter, respeitando o `retryDelay` da API. 429 de **cota diária** não é repetido: marca a cota como esgotada até virar o dia. 400/401/402/403 não são repetidos. |
| Timeout | idem | `AbortSignal` passado ao SDK + corrida com um temporizador. |
| Circuit breaker | idem | Um por modelo (a sobrecarga — 503 — é de cada modelo). Abre depois de N falhas transitórias seguidas e deixa passar uma chamada de teste depois do tempo. |
| Cache | [`lib/llm/cache.ts`](lib/llm/cache.ts) | Só em memória, com validade e tamanho máximo. Chave = SHA-256 de (versão dos prompts, operação, modelo, texto **mascarado**). |
| Contador de uso | [`lib/llm/uso.ts`](lib/llm/uso.ts) | Só em memória. Conta chamadas, cache, erros, novas tentativas e fallbacks; loga um aviso ao passar de 80% do RPM ou do RPD. |
| Fallback | [`lib/llm/comFallback.ts`](lib/llm/comFallback.ts) | Qualquer falha do Gemini → [`lib/llm/heuristico.ts`](lib/llm/heuristico.ts) (regex/templates). A tela mostra "Modo simplificado" com o motivo. |

Todo JSON (inclusive a saída do LLM) é validado com Zod ([`lib/schemas/index.ts`](lib/schemas/index.ts)).

### Escolha de OCR

| Opção | Prós | Contras |
|---|---|---|
| **tesseract.js com modelo `por` local (usado)** | Puro npm, sem binário para instalar; funciona igual no Windows e no deploy | Mais lento que o binário; fraco em foto com perspectiva; pode travar em imagem só com ruído (por isso há timeout) |
| Binário do Tesseract via servidor | Mais rápido; detecção de orientação nativa (OSD) | Exige instalação no sistema e no deploy; não roda em serverless comum |
| Camada de texto do PDF (`unpdf`, usada quando existe) | Texto exato, confiança 1, sem OCR | Só serve para PDF digital |

Pré-processamento ([`lib/pipeline/ocr.ts`](lib/pipeline/ocr.ts), com `sharp`): orientação EXIF, escala para ~2000 px, tons de cinza e normalização de contraste.
Se a confiança da 1ª leitura ficar abaixo de 70%, o app tenta variantes dentro de um orçamento de tempo e fica com a de maior confiança:
mediana + binarização, e rotações de 180°, 90° e 270°. O pacote `por` não traz o modelo de orientação (OSD) do Tesseract, por isso a rotação é por tentativa.
Não há correção de perspectiva. Se a confiança final for muito baixa, o app pede uma nova foto com dicas (boa luz, papel plano, sem sombra).

### Privacidade (LGPD)

- O arquivo é lido em memória no route handler e descartado. Nada é gravado em disco, banco ou navegador.
- Antes de qualquer chamada externa, CPF, CNPJ, CNH, RENAVAM, placa, CEP, e-mail, telefone e campos com rótulo de nome/endereço são substituídos por marcadores (`[CPF]`, `[NOME]`...).
- **Só texto mascarado sai do servidor.** A imagem nunca é enviada ao Gemini.
- O cache guarda só respostas do Gemini (que contêm texto mascarado), em memória, e expira.
- O segundo passo (`/api/explicar`) recebe só os campos confirmados, que não contêm PII.
- Logs: [`lib/log.ts`](lib/log.ts) aceita apenas nome de evento e números. Erros são registrados sem mensagem.
- Sem login, sem analytics, `Cache-Control: no-store`.
- A redação por regex não é perfeita (ver avaliação): é mais um motivo para usar só documentos sintéticos no plano gratuito.

## Base de conhecimento

Arquivos: [`knowledge/multas.yaml`](knowledge/multas.yaml) (conteúdo jurídico) e [`knowledge/geral.yaml`](knowledge/geral.yaml) (feriados e orientações do app).

Campos de cada entrada:

| Campo | Descrição |
|---|---|
| `id` | identificador estável (`a-z0-9-`) |
| `natureza` | `legal` (vem de norma) ou `orientacao` (texto do app, não jurídico) |
| `uso` | `explicacao` (pode ser citada pelo LLM), `regra` (lida pelo código), `calendario` (feriados) |
| `titulo`, `referencia` | nome e referência (ex.: "CTB, art. 282, § 4º") |
| `texto` | versão em linguagem simples. **Não pode dizer nada além de `texto_fonte`.** |
| `texto_fonte` | citação literal da fonte oficial |
| `fonte` | URL oficial (`.gov.br`); para orientações, `interna` |
| `data_verificacao` | quando o `texto_fonte` foi conferido na fonte |
| `status` | `verificado` (usada) ou `a_verificar` (ignorada pelo app) |
| `revisao_humana` | `pendente` ou `aprovada` (por advogado/despachante) |
| `aplica_a` | tipos de documento e, opcionalmente, códigos de infração |
| `dados` | valores estruturados para o código (ex.: `dias_minimos: 30`) |
| `todo` | o que falta conferir |

O carregador valida tudo com Zod e **falha ao iniciar** se uma entrada `verificado` não tiver data, tiver texto "TODO" ou, sendo legal, não tiver `texto_fonte` e URL `.gov.br`.

### Como atualizar a base

1. Abra a página oficial (Planalto, gov.br) e copie o trecho **literal** para `texto_fonte`.
2. Escreva `texto` em linguagem simples, sem acrescentar nada.
3. Preencha `referencia`, `fonte`, `data_verificacao` e mude `status` para `verificado`.
4. Se a regra é usada em cálculo, coloque os números em `dados` e escreva um teste.
5. Peça revisão de um profissional e então mude `revisao_humana` para `aprovada`.
6. Incremente `PROMPTS_VERSAO` em [`lib/llm/prompts.ts`](lib/llm/prompts.ts) se mudou prompt ou schema (invalida o cache).
7. Rode `npm run check`, `npm run eval` e, se tiver cota, `npm run eval:a`.

### Processo de revisão periódica

- **Mensal**: `npm run base:revisar`. Ele sai com erro se alguma verificação tiver mais de 180 dias (bom para um job agendado no CI).
- **A cada mudança legal** (nova lei ou resolução sobre trânsito): reabrir as entradas afetadas e conferir.
- **Trimestral**: revisão por advogado/despachante de todas as entradas com `revisao_humana: pendente`; rodar `npm run eval:a` e comparar com o relatório anterior em `eval/resultados/`.
- **A cada troca de modelo do Gemini** (ou aviso de descontinuação): rodar `npm run eval:a` antes de trocar em produção.
- Toda mudança na base passa por *pull request* com o link da fonte no texto do PR.

## Como adicionar um novo tipo de documento

Exemplo: "notificação de suspensão do direito de dirigir".

1. **Schemas**: acrescente o tipo em `TipoDocumento` e em `ClassificacaoLLM.tipo` ([`lib/schemas/index.ts`](lib/schemas/index.ts)). O JSON Schema enviado ao Gemini é gerado desses mesmos schemas.
2. **Classificação**: descreva a nova categoria em `SYSTEM_CLASSIFICAR` ([`lib/llm/prompts.ts`](lib/llm/prompts.ts)) e trate-a em [`lib/pipeline/analisar.ts`](lib/pipeline/analisar.ts) (hoje, qualquer tipo fora de autuação/penalidade é recusado). Incremente `PROMPTS_VERSAO`.
3. **Campos**: se o documento tem campos diferentes, crie um schema de extração próprio e o respectivo prompt.
4. **Fallback**: ensine o reconhecimento por título e os campos básicos ao [`lib/llm/heuristico.ts`](lib/llm/heuristico.ts), para o app não quebrar sem cota.
5. **Base**: crie entradas com `aplica_a.tipo_documento: [novo_tipo]`, começando como `a_verificar`.
6. **Prazos**: acrescente as regras em [`lib/pipeline/deadlines.ts`](lib/pipeline/deadlines.ts) lendo `dados` **somente** de entradas verificadas (`dadosVerificados`).
7. **Interface**: rótulos e textos de ajuda em [`components/Confirmacao.tsx`](components/Confirmacao.tsx).
8. **Avaliação**: inclua casos sintéticos do novo tipo no gerador e rode `npm run eval` e `npm run eval:a` antes de liberar.

## Avaliação

Resumo (36 casos sintéticos, nov/2026): com o Gemini (`gemini-3.5-flash-lite`, chamada combinada) a acurácia média dos campos foi
**95%**, contra **79%** só com regras, sem erro silencioso real, com 100% de recusa correta e sem PII no texto enviado.
Detalhes, modos de falha e a comparação A × B em [`eval/README.md`](eval/README.md) e [`eval/resultados/`](eval/resultados/).

## Pendências antes de uso real

### a) Conteúdo marcado como `a_verificar` (o app não usa)

| Entrada | O que falta |
|---|---|
| `contran-918-prazos-processo` | Texto da Resolução CONTRAN sobre prazos do processo (defesa prévia, indicação do condutor) |
| `prazo-prorrogacao-dia-util` | Se um prazo que termina em dia sem expediente passa para o próximo dia útil, e qual norma diz isso |
| `contagem-dias-corridos-ou-uteis` | Se os prazos do CTB contam em dias corridos ou úteis (hoje o app mostra os dois e usa a data impressa) |
| `ctb-284-sne-60` | Desconto de 40% via SNE: o texto lido estava incompleto (condições de adesão do órgão) |
| `tabela-codigos-enquadramento` | Tabela oficial de códigos de infração com gravidade (hoje o código só é validado pelo formato) |
| `multiplicadores-multa` | Infrações com valor multiplicado (hoje o app só avisa que o valor não é um dos quatro básicos) |
| `desconto-na-fase-de-autuacao` | Se é possível pagar com desconto já na fase de autuação |

Entradas `verificado` com TODO: `ctb-281-expedicao-30-dias` (de quando contam os 30 dias) e `ctb-288-segunda-instancia`
(conferir a contagem do prazo na página oficial).

### b) Validação por advogado ou despachante

- **Todas as 22 entradas `verificado` estão com `revisao_humana: pendente`**, em especial os textos em linguagem simples de
  prazos (`ctb-281a`, `ctb-282-recurso-prazo-minimo`, `ctb-257-indicacao-condutor`), valores e pontos (`ctb-258`, `ctb-259`)
  e pagamento com 80% (`ctb-284-pagamento-80`).
- O cálculo de prazos: a data impressa no documento é a referência, e a contagem de dias corridos e úteis é informativa.
- A neutralidade dos textos de "opções" e de "quando buscar ajuda" (`orient-*`).
- **Advogado**: adequação do uso do plano gratuito do Gemini (os termos falam em uso profissional, "not for consumer use"),
  registro da operação de tratamento (LGPD) e política de privacidade.

### c) Limitações e modos de falha observados

Ver "Onde falha" em [`eval/README.md`](eval/README.md): fotos ruins (muitos campos para conferir), cartas sem rótulos sem o Gemini,
documentos ilegíveis que levam até ~5 min para serem recusados, sobrecarga (503) do Gemini, redação de PII por regex
sem garantia de 0% e casos de avaliação todos sintéticos.

### d) Consumo de chamadas ao Gemini por documento (chamada combinada)

| Situação | Chamadas |
|---|---|
| Notificação (análise + explicação), sem sobrecarga | ~2 (+1 quando o verificador pede nova versão) |
| Notificação com o modelo sobrecarregado (nov/2026) | ~5 (média medida, com as repetições) |
| Documento de outro tipo (recusado) | 1 |
| Documento ilegível (barrado na pré-checagem) | 0 |
| Mesmo texto enviado de novo (cache) | 0 |

## Testes

`npm test` cobre:
- cálculo de prazos (fim de semana, feriado nacional, Páscoa, virada de ano, prazo vencido, ausência de data);
- redação de PII (inclusive casos que escapam da regex);
- validadores (CPF, CNPJ, CNH, RENAVAM, código, valor) e regras de validação e alertas;
- verificador de afirmações e a orquestração da explicação com um LLM falso que tenta inventar conteúdo;
- **cliente Gemini com transporte simulado**: 429 por minuto (repete com o atraso pedido), 429 de cota diária (não repete), timeout, 5xx abrindo o circuito, 400, JSON inválido, resposta cortada, cache, falta de configuração, limite de tamanho;
- limitador (janela por minuto, teto diário, virada no horário do Pacífico), backoff com jitter e cache;
- **fallback**: pipeline completo e explicação sem cota, sem quebrar, com aviso e sem PII no texto enviado.

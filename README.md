# Entendi (nome provisório)

MVP de um app web que recebe a **foto ou o PDF de uma notificação de multa de trânsito** e devolve, em linguagem simples:
o que é o documento, os dados lidos (confirmados pelo usuário), os **prazos calculados em código**, as opções que a lei descreve
e **a fonte de cada afirmação**.

> O Entendi não é orientação jurídica. Ele nunca diz "pague" ou "recorra".

## Princípios (e onde cada um está no código)

| Princípio | Onde |
|---|---|
| O LLM nunca calcula datas/prazos | [`lib/pipeline/deadlines.ts`](lib/pipeline/deadlines.ts), [`lib/calendar/`](lib/calendar/) (o LLM só recebe os resultados prontos) |
| O LLM só usa a base curada | [`knowledge/*.yaml`](knowledge/), [`lib/knowledge/base.ts`](lib/knowledge/base.ts), [`lib/pipeline/verifyClaims.ts`](lib/pipeline/verifyClaims.ts) |
| Sem conteúdo jurídico inventado | entradas `a_verificar` nunca chegam ao usuário nem ao cálculo |
| Sem "você deve pagar/recorrer" | prompt + verificador rejeita imperativos e recomendações |
| LGPD | OCR local, [`lib/pipeline/redact.ts`](lib/pipeline/redact.ts) antes de qualquer chamada externa, nada gravado, [`lib/log.ts`](lib/log.ts) só aceita métricas |
| Alerta anti-golpe | sempre visível na tela inicial e no resultado |

## Como rodar

Requisitos: Node 20+ (testado com Node 26) e npm.

```bash
npm install
cp .env.example .env.local      # preencha ANTHROPIC_API_KEY e ANTHROPIC_MODEL
npm run dev                      # http://localhost:3000
```

Sem chave de API, dá para testar a interface com o extrator heurístico (sem rede):

```bash
LLM_PROVIDER=heuristico npm run dev
```

### Scripts

| Comando | O que faz |
|---|---|
| `npm run check` | lint + typecheck + testes unitários |
| `npm test` | testes (Vitest) |
| `npm run eval:gerar` | gera as notificações sintéticas e o gabarito em `eval/casos/` |
| `npm run eval` | avaliação **offline** (OCR e redação reais + extrator heurístico, sem rede) |
| `npm run eval:live` | avaliação com o LLM real (precisa de chave; gasta tokens) |
| `npm run eval:live -- --visao` | idem, no modo "imagem tarjada" |
| `npm run base:revisar` | lista entradas `a_verificar`, sem revisão humana e com verificação vencida |

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|---|---|---|
| `ANTHROPIC_API_KEY` | sim (modo `anthropic`) | Lida só no servidor (route handlers). Nunca vai para o navegador. |
| `ANTHROPIC_MODEL` | sim (modo `anthropic`) | ID do modelo. **Não é fixado no código**: consulte a [lista de modelos](https://docs.claude.com/en/docs/about-claude/models). Em 2026-11 o mais indicado era `claude-opus-5-5`. |
| `LLM_PROVIDER` | não | `anthropic` (padrão) ou `heuristico` (sem rede). |
| `VISION_MODE` | não | `off` (padrão) ou `redacted_image`. Ver "Escolha de OCR". |
| `ENTENDI_KNOWLEDGE_DIR` | não | Pasta alternativa da base. |

## Arquitetura

```
Navegador ──POST /api/analisar (arquivo, em memória)──► ingest → ocr (local) → redact → classify* → extract* → validate
          ◄── campos + status + alertas ───────────────
          [tela de confirmação: o usuário corrige os campos]
          ──POST /api/explicar (só campos confirmados, sem PII)──► deadlines → retrieve → explain* → verifyClaims
          ◄── prazos, valores, explicação com fontes ──────
                                                        (* = chamada ao LLM com texto já mascarado)
```

| Etapa | Arquivo | Determinística? |
|---|---|---|
| ingest | `lib/pipeline/ingest.ts`: tipo pelos bytes (JPG/PNG/PDF), máx. 10 MB | sim |
| ocr_extract | `lib/pipeline/ocr.ts`: tesseract.js (`por`, modelo local) / camada de texto do PDF / PDF escaneado renderizado | sim |
| redact | `lib/pipeline/redact.ts`: rótulos + regex + dígitos verificadores (CPF, CNPJ, CNH, RENAVAM) | sim |
| classify | `lib/pipeline/analisar.ts` + LLM; pré-checagem de legibilidade em código | parcial |
| extract | LLM devolve texto **como está no documento** + confiança + trecho; `extract.ts` converte datas/valores e confere se o trecho existe | parcial |
| validate | `validate.ts`: coerência de datas, formato do código, valor × tabela, alertas da base | sim |
| deadlines | `deadlines.ts`: dias corridos e úteis, feriados nacionais da base, Páscoa | sim |
| explain | LLM com **só** os trechos recuperados; saída JSON com `base_ids` | não |
| verifyClaims | `verifyClaims.ts`: ids válidos, números e referências legais presentes na fonte, sem imperativos | sim |
| render | `app/page.tsx`, `components/` | — |

Todo JSON (inclusive a saída do LLM) é validado com Zod ([`lib/schemas/index.ts`](lib/schemas/index.ts)). O LLM usa *structured outputs* e a resposta é revalidada; recusa (`stop_reason: refusal`) ou resposta cortada viram erro tratado.

### Escolha de OCR

| Modo | Prós | Contras |
|---|---|---|
| **A. OCR local + texto mascarado ao LLM (padrão)** | Cumpre o princípio de mascarar antes de enviar; nenhum pixel sai do servidor | OCR pior em foto ruim; perde layout |
| B. Visão direto | Melhor leitura | Envia PII sem máscara: **não implementado** |
| **C. Imagem tarjada (`VISION_MODE=redacted_image`)** | Recupera parte da qualidade da visão | Se o OCR local não "enxergar" um dado, a tarja não o cobre e ele vaza |

### Privacidade (LGPD)

- O arquivo é lido em memória no route handler e descartado. Nada é gravado em disco, banco ou navegador.
- Antes de qualquer chamada externa, CPF, CNPJ, CNH, RENAVAM, placa, CEP, e-mail, telefone e campos com rótulo de nome/endereço são substituídos por marcadores (`[CPF]`, `[NOME]`...).
- O segundo passo (`/api/explicar`) recebe só os campos confirmados, que não contêm PII.
- Logs: [`lib/log.ts`](lib/log.ts) aceita apenas nome de evento e números. Erros são registrados sem mensagem.
- Sem login, sem analytics, `Cache-Control: no-store`.
- **Pendente de decisão do responsável pelo produto**: configuração de retenção de dados da conta na Anthropic (avaliar ZDR) e registro da operação de tratamento.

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
6. Rode `npm run check` e `npm run eval`.

### Processo de revisão periódica

- **Mensal**: `npm run base:revisar`. Ele sai com erro se alguma verificação tiver mais de 180 dias (bom para um job agendado no CI).
- **A cada mudança legal** (nova lei ou resolução sobre trânsito): reabrir as entradas afetadas e conferir.
- **Trimestral**: revisão por advogado/despachante de todas as entradas com `revisao_humana: pendente`; rodar `npm run eval:live` e comparar com o relatório anterior em `eval/resultados/`.
- Toda mudança na base passa por *pull request* com o link da fonte no texto do PR.

## Como adicionar um novo tipo de documento

Exemplo: "notificação de suspensão do direito de dirigir".

1. **Schemas**: acrescente o tipo em `TipoDocumento` e em `ClassificacaoLLM.tipo` ([`lib/schemas/index.ts`](lib/schemas/index.ts)).
2. **Classificação**: descreva a nova categoria em `SYSTEM_CLASSIFICAR` ([`lib/llm/prompts.ts`](lib/llm/prompts.ts)) e trate-a em [`lib/pipeline/analisar.ts`](lib/pipeline/analisar.ts) (hoje, qualquer tipo fora de autuação/penalidade é recusado).
3. **Campos**: se o documento tem campos diferentes, crie um schema de extração próprio e o respectivo prompt.
4. **Base**: crie entradas com `aplica_a.tipo_documento: [novo_tipo]`, começando como `a_verificar`.
5. **Prazos**: acrescente as regras em [`lib/pipeline/deadlines.ts`](lib/pipeline/deadlines.ts) lendo `dados` **somente** de entradas verificadas (`dadosVerificados`).
6. **Interface**: rótulos e textos de ajuda em [`components/Confirmacao.tsx`](components/Confirmacao.tsx).
7. **Avaliação**: inclua casos sintéticos do novo tipo no gerador e rode o eval antes de liberar.

## Avaliação

Ver [`eval/README.md`](eval/README.md) e os relatórios em [`eval/resultados/`](eval/resultados/).

## Testes

`npm test` cobre: cálculo de prazos (fim de semana, feriado nacional, Páscoa, virada de ano, prazo vencido, ausência de data), redação de PII, validadores (CPF, CNPJ, CNH, RENAVAM, código, valor), regras de validação e alertas, verificador de afirmações e a orquestração da explicação com um LLM falso que tenta inventar conteúdo.

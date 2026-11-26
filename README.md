# Entendi (nome provisório)

App web que recebe a **foto ou o PDF de um documento** (ou a **linha digitável** de um boleto ou guia) e explica, em linguagem
simples, o que ele é, os dados lidos e conferidos, e **a fonte de cada afirmação**.

> O Entendi não é orientação jurídica, contábil nem financeira. Ele nunca diz "pague", "recorra" ou "declare", e nunca afirma
> que um valor é devido.

| Documento | Plugin | Nível | O que o app faz |
|---|---|---|---|
| Notificação de multa de trânsito (autuação ou penalidade) | `multa_transito` | AMARELO | extrai e confirma campos; prazos calculados em código; explicação só com a base curada |
| Boleto bancário | `boleto_bancario` | VERDE | DVs, banco, valor e vencimento pelo código (BCB/FEBRABAN); compara com o impresso; sem LLM |
| Guia de arrecadação / conta com código (DARF, DAS, IPTU, conta de luz…) | `guia_arrecadacao` | VERDE | segmento, valor, DVs (módulo 10/11); tipo por sinais; nunca calcula juros e multa |
| Qualquer outro | `generico` | CINZA | resumo em que cada frase tem o trecho literal do documento; nunca cita lei nem calcula prazo |

Próximas fases (stubs documentados): [`docs/plugins/futuros.md`](docs/plugins/futuros.md).

## Princípios e onde estão no código

| Princípio | Onde |
|---|---|
| O LLM nunca calcula datas, prazos, valores, juros, totais ou DVs | [`lib/pipeline/deadlines.ts`](lib/pipeline/deadlines.ts), [`lib/documentos/febraban.ts`](lib/documentos/febraban.ts) |
| O LLM nunca cita norma de memória | [`knowledge/`](knowledge/) + [`lib/pipeline/verifyClaims.ts`](lib/pipeline/verifyClaims.ts) (o CINZA não cita norma nenhuma) |
| Conteúdo jurídico só da base curada, com fonte | `status: verificado_fonte`; `a_verificar` nunca chega ao usuário; nada vira "aprovado" sem revisão humana |
| Privacidade (LGPD), fail-closed | OCR e leitura de código **locais**; [`lib/pipeline/redact.ts`](lib/pipeline/redact.ts) antes de qualquer chamada; tipo `MaskedText`; redação insegura → não chama o provedor; nada gravado; logs só com métricas ([`lib/log.ts`](lib/log.ts)) |
| Documento é entrada não confiável | delimitado e rotulado no prompt; saída só JSON validado; verificador em código; testes e eval de injeção |
| Falhar com honestidade | ilegível recusado em segundos; sem LLM, modo de regras com aviso; frase sem fonte é omitida |
| Alerta anti-golpe | tela inicial, achados verificáveis (código × impresso), orientação para conferir o beneficiário no banco |

## Como rodar

Requisitos: Node 22+ (testado no 26).

```bash
npm install
cp .env.example .env.local   # LLM_PROVIDER=none funciona sem chave nenhuma
npm run dev                  # http://localhost:3000
```

### Modos de execução (seção 5.5)

| `LLM_ENV` | Para quê | Regras |
|---|---|---|
| `test` (padrão) | desenvolvimento e testes | faixa "modo de teste" na tela; o usuário declara que o documento é **fictício ou autorizado** (checado também no servidor) |
| `production` | uso público | só inicia com `LEGAL_APPROVED=true`, `LLM_PROVIDER_TIER=paid`, chave e modelo configurados ([`instrumentation.ts`](instrumentation.ts)) |

`LLM_PROVIDER`: `gemini`, `anthropic` ou `none` (só regras e templates). IDs de modelo, preços e cotas **não ficam no código**:
modelos em `LLM_MODEL_*`, preços em [`config/pricing.json`](config/pricing.json) (com data e fonte da consulta).

> **Plano gratuito do Gemini:** o Google pode usar o conteúdo enviado para melhorar produtos e revisores humanos podem lê-lo.
> Use **só documentos sintéticos** nesse plano. A adequação dos termos ao produto é decisão do jurídico da empresa
> (ver [`docs/relatorio_final.md`](docs/relatorio_final.md), "Pontos para o jurídico").

### Scripts

| Script | O que faz |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm test` | testes (Vitest; inclui property-based com fast-check) |
| `npm run lint` / `typecheck` | ESLint (proíbe SDK de provedor fora de `lib/providers`) / TypeScript |
| `npm run e2e` | fluxo no navegador (Playwright, viewport de celular) |
| `npm run base:revisar` | verifica a base curada (CI falha em URL ausente ou vigência vencida) |
| `npm run eval` / `eval:a` | avaliação da multa (variante B regras / A provedor) |
| `npm run eval:plugins` / `eval:plugins:a` | avaliação de boleto, guia e genérico |
| `npm run eval:plugins:gerar` | regenera os casos sintéticos dos plugins |
| `npm run eval:pii` / `eval:injecao` | redação (104 casos sintéticos) / prompt injection |
| `npm run ci` | tudo o que o CI roda |

## Arquitetura

```
Navegador ─POST /api/analisar (arquivo OU linha digitável; em memória)─►
   ingest (magic bytes, limites) → código de barras da imagem (zxing, local) → OCR local (tesseract/unpdf)
   → linhas digitáveis no texto → REDAÇÃO de PII (fail-closed) → classificação por SINAIS (texto e códigos)
   → plugin.extract (regras primeiro; LLM só para o que falta, com texto mascarado) → plugin.validate (achados)
◄─ campos + achados + selo de risco      (genérico: resultado pronto, sem confirmação)
   [tela de confirmação: o usuário corrige o que foi lido]
─POST /api/explicar (só campos confirmados)─►
   multa: deadlines → retrieve (base) → explain (LLM) → verify → render
   boleto/guia: achados e cálculos refeitos em código + textos da base (sem LLM)
◄─ explicação: afirmacoes[{texto, tipo: campo|calculo|base|trecho, ref}] + fontes + limitações
```

- Contrato de plugin: [`lib/plugins/tipos.ts`](lib/plugins/tipos.ts); registro e sinais: [`lib/plugins/registro.ts`](lib/plugins/registro.ts);
  orquestrador: [`lib/pipeline/analisar.ts`](lib/pipeline/analisar.ts). Como criar um plugin: [`docs/como-criar-plugin.md`](docs/como-criar-plugin.md).
- Camada de provedor: [`lib/providers/`](lib/providers/) (Gemini, Anthropic, none), com limitador e circuito por modelo, orçamento de
  tempo por documento, orçamento diário, cache e contagem de tokens. Como adicionar um: [`docs/como-adicionar-provedor.md`](docs/como-adicionar-provedor.md).
- Segurança HTTP: CSP com nonce ([`proxy.ts`](proxy.ts)), HSTS em produção, rate limit por IP, checagem de origem, corpo com teto real,
  Zod em toda rota ([`lib/seguranca/http.ts`](lib/seguranca/http.ts)); teste de que o bundle do navegador não contém segredos.

## Base de conhecimento

Arquivos em [`knowledge/<dominio>/`](knowledge/), schema da seção 8 em [`lib/knowledge/base.ts`](lib/knowledge/base.ts).
Uma entrada só é usada se `status: verificado_fonte`, não `reprovada` e dentro da vigência. Toda afirmação mostra
"Conteúdo ainda não revisado por profissional" enquanto `revisao_humana` não for `aprovada` — **hoje nenhuma é**.
Processo de atualização e revisão: [`docs/base-e-revisao.md`](docs/base-e-revisao.md); perguntas para o revisor: [`docs/pacote_revisao.md`](docs/pacote_revisao.md).

## Avaliação

Casos **sintéticos** em `eval/casos` (multa) e `eval/{boleto,guia,generico}` (plugins). Fotos reais autorizadas vão em
`eval/real/`, que está no `.gitignore` e **nunca** deve ser versionado. Resultados e comparação A × B (× C): [`eval/resultados/`](eval/resultados/)
e [`docs/relatorio_final.md`](docs/relatorio_final.md).

## Documentação

| Documento | Para quê |
|---|---|
| [`docs/relatorio_final.md`](docs/relatorio_final.md) | métricas, riscos, pontos para o jurídico, recomendação de provedor, Fase 2 |
| [`docs/runbook.md`](docs/runbook.md) | cota esgotada, provedor fora, suspeita de vazamento, base desatualizada |
| [`docs/privacidade.md`](docs/privacidade.md) | política de privacidade em linguagem simples (rascunho para o jurídico) |
| [`docs/como-criar-plugin.md`](docs/como-criar-plugin.md) / [`docs/como-adicionar-provedor.md`](docs/como-adicionar-provedor.md) | guias de extensão |
| [`docs/base-e-revisao.md`](docs/base-e-revisao.md) | atualizar a base e o processo de revisão humana |
| [`docs/auditoria.md`](docs/auditoria.md), [`docs/baseline.md`](docs/baseline.md), [`docs/plano.md`](docs/plano.md), `docs/checkpoint-*.md` | histórico da expansão |

## Limitações conhecidas

- OCR de foto ruim erra; por isso todo campo lido vai para confirmação e divergências antes da confirmação são "atenção", não "alerta".
- Conferir os dígitos do código **não prova quem emitiu** o boleto: o app orienta a conferir o beneficiário no banco.
- No campo 5 do boleto (fator + valor), 5,5% das trocas de 1 dígito não mudam o DV geral (a especificação dá DV 1 para três restos);
  a comparação com o valor e o vencimento impressos cobre esse caso.
- O fator de vencimento se repete a cada 9.000 dias; sem data impressa, o app escolhe o ciclo mais próximo de hoje.
- Nomes e endereços sem rótulo podem escapar da redação (ver `eval:pii`); por isso a política é minimizar o que sai do servidor.
- Feriados estaduais e municipais não entram na contagem de dias úteis.
- QR Code Pix: o app só informa que ele existe; não decodifica nem confere.

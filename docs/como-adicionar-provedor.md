# Como adicionar um provedor de LLM

A interface é `LLMProvider` ([`lib/providers/tipos.ts`](../lib/providers/tipos.ts)): `classify`, `extract`, `explain` e `usage`.
Todas recebem **`MaskedText`**, um tipo que só [`redigir()`](../lib/pipeline/redact.ts) produz — o compilador impede mandar texto cru.

O que é comum a todos os provedores já existe no núcleo ([`lib/providers/nucleo.ts`](../lib/providers/nucleo.ts)):
limitador por modelo, circuito, backoff com teto de latência, orçamento de tempo do documento (`prazoFinal`), orçamento diário,
cache por hash e contagem de tokens. Um provedor novo só implementa o **transporte**.

## Passos

1. **Dependência**: justifique no commit (motivo, alternativa, licença, manutenção) e rode `npm audit`. Desligue as
   repetições automáticas do SDK (o núcleo controla as novas tentativas).
2. **Transporte** em `lib/providers/<nome>.ts`, implementando `Transporte`:
   - `chamar({ operacao, modelo, sistema, texto, schema, maxTokens, signal })` → `{ saida, parada: "ok" | "max_tokens" | "recusa",
     tokensEntrada, tokensSaida }`, com **saída estruturada** (JSON Schema gerado do Zod); o núcleo valida `saida` com Zod;
   - `classificarFalha(e)` → `FalhaClassificada` ([`lib/llm/resiliencia.ts`](../lib/llm/resiliencia.ts)): transitória
     (429/5xx/timeout/sobrecarga, repete), cota diária ou permanente (autenticação, requisição inválida). Veja [`anthropic.ts`](../lib/providers/anthropic.ts) (erros tipados, 529, `refusal`) e [`gemini.ts`](../lib/providers/gemini.ts).
3. **Configuração** em [`lib/config/index.ts`](../lib/config/index.ts): valor novo em `LLM_PROVIDER`, chave `<NOME>_API_KEY`
   (nunca com prefixo `NEXT_PUBLIC_`), e o caso em `transporteDe` ([`lib/providers/index.ts`](../lib/providers/index.ts)).
   **Não** escreva ID de modelo, preço ou cota no código: modelo em `LLM_MODEL_*`, preço em [`config/pricing.json`](../config/pricing.json)
   com `consultado_em` e `fonte` (ou `null` se não der para confirmar).
4. **ESLint**: acrescente o pacote do SDK à regra `no-restricted-imports` em [`eslint.config.mjs`](../eslint.config.mjs).
5. **Testes com mock** (ver [`tests/provedores.test.ts`](../tests/provedores.test.ts)): 429, 5xx, timeout, circuito aberto, cota,
   saída inválida, recusa, orçamento de tempo sob 503.
6. **Bundle**: `npm run build && npm run seguranca:bundle` confirma que a chave não vai para o navegador.
7. **Avaliação**: rode `npm run eval:a`, `npm run eval:plugins:a`, `npm run eval:injecao` e `npm run eval:pii` com o provedor novo
   e compare com as outras variantes (custo por documento e projeção mensal entram automaticamente).
8. **Jurídico**: termos de uso, retenção, treino com dados, região de processamento e contrato precisam de aprovação antes de
   `LLM_ENV=production` (o app exige `LEGAL_APPROVED=true` e `LLM_PROVIDER_TIER=paid`).

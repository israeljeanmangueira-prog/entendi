# Runbook operacional

Logs: JSON por linha, só com etapa, evento, duração e contagens ([`lib/log.ts`](../lib/log.ts)). **Nunca** acrescente texto do
documento a um log, nem para depurar.

## 1. Cota do provedor esgotada

**Sinais:** eventos `llm` `fallback_cota_esgotada`; tela com "O limite diário de uso do assistente de linguagem acabou".
**Efeito:** o app continua funcionando no modo de regras (multa com regex; boleto e guia não são afetados; genérico vira resumo
determinístico).
**Ações:**
1. Confirme no console do provedor (AI Studio / Anthropic Console) se a cota do projeto acabou ou se foi o `LLM_DAILY_BUDGET` local.
2. Se for o orçamento local e houver cota no provedor, ajuste `LLM_DAILY_BUDGET` e reinicie.
3. Se for a cota do provedor: aguardar a renovação (Gemini: meia-noite do Pacífico) ou migrar de plano. **Não** troque para uma
   chave pessoal nem para outro projeto sem aprovação.

## 2. Provedor lento ou fora do ar

**Sinais:** `fallback_indisponivel`, `fallback_tempo_esgotado`, circuito aberto, latência p95 acima de `DOC_TIME_BUDGET_MS`.
**Efeito:** respostas em modo de regras com aviso; nenhum documento espera além do orçamento de tempo.
**Ações:** verificar a página de status do provedor; se persistir, `LLM_PROVIDER=none` (modo só regras) é seguro e reversível.
Para trocar de provedor, siga [`docs/como-adicionar-provedor.md`](como-adicionar-provedor.md) — inclusive o passo jurídico.

## 3. Suspeita de vazamento de dados pessoais

**Exemplos:** relato de usuário, achado em revisão de código, `eval:pii` com vazamento.
1. **Conter:** `LLM_PROVIDER=none` e reinício (nada mais sai do servidor). Se o problema for na tela ou nos logs, tire do ar.
2. **Avaliar:** reproduza com documento **sintético** equivalente; rode `npm run eval:pii`. Identifique o padrão que escapou
   (ex.: nome sem rótulo) e o período afetado (pelos deploys).
3. **Corrigir:** acrescente casos em `eval/pii/casos.ts` e testes, corrija `redact.ts`, rode `npm run ci` e o eval.
4. **Comunicar:** acione o encarregado (DPO) e o jurídico — eles decidem sobre notificação à ANPD e aos titulares (LGPD, art. 48).
   Não apague logs relevantes; eles não contêm conteúdo, só tempos e contagens.
5. **Provedor:** verifique com o jurídico a política de retenção do plano contratado e, se houver, o pedido de exclusão.

## 4. Base de conhecimento desatualizada

**Sinais:** `npm run base:revisar` com avisos de verificação antiga (`KB_STALE_DAYS`) ou erro de vigência vencida (CI falha).
**Ações:** siga [`docs/base-e-revisao.md`](base-e-revisao.md). Uma entrada com vigência vencida deixa de ser usada
automaticamente — o app passa a dizer "não tenho informação verificada" naquele ponto, o que é seguro.
Mudança em norma de trânsito, no leiaute FEBRABAN ou no fator de vencimento exige revisão imediata, não periódica.

## 5. Fotos reais para avaliação

Só com autorização por escrito do titular e sem dados de terceiros. Ficam em `eval/real/` (no `.gitignore`), fora de backups
compartilhados, e são apagadas ao fim da avaliação. **Nunca** versionar, anexar em issue ou enviar a um provedor no plano gratuito.

## 6. Comandos úteis

| Situação | Comando |
|---|---|
| Saúde geral | `npm run ci` |
| Base | `npm run base:revisar` |
| Redação | `npm run eval:pii` |
| Injeção (com provedor) | `npm run eval:injecao` |
| Regressão multa / plugins | `npm run eval` e `npm run eval:plugins` (variantes `:a` com provedor) |

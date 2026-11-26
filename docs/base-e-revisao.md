# Base de conhecimento: atualização e revisão humana

## Regras

- Arquivos em `knowledge/<dominio>/*.yaml` (hoje: `transito`, `geral`, `pagamentos`), validados com Zod ao carregar
  ([`lib/knowledge/base.ts`](../lib/knowledge/base.ts)).
- `natureza`: `legal` (norma; URL `.gov.br` obrigatória), `tecnica` (especificação publicada, como FEBRABAN; URL https e citação)
  ou `orientacao` (texto do próprio app, sem conteúdo jurídico).
- Uma entrada só chega ao usuário ou a um cálculo se **utilizável**: `status: verificado_fonte`, `revisao_humana` diferente de
  `reprovada` e dentro de `vigencia_inicio`/`vigencia_fim`.
- `verificado_fonte` exige `data_verificacao` e, para `legal`/`tecnica`, `fonte.citacao` **literal** do texto lido.
- `revisao_humana: aprovada` exige `revisado_por` e `data_revisao` — e **só o revisor humano** muda isso.
- Enquanto a revisão estiver pendente, a tela mostra "Conteúdo ainda não revisado por profissional" ao lado de cada afirmação.

## Como atualizar uma entrada

1. Abra a fonte oficial e copie o trecho exato para `fonte.citacao`; atualize `fonte.url`, `trecho_referencia` e `data_verificacao`.
2. Reescreva `texto` em linguagem simples **sem acrescentar nada** que não esteja na citação.
3. Se mudou o sentido, volte `revisao_humana` para `pendente`.
4. Rode `npm run base:revisar` e `npm test`. O CI falha com URL ausente em entrada verificada ou vigência vencida, e avisa quando a
   verificação passa de `KB_STALE_DAYS` (padrão 180 dias).

## Processo de revisão humana

1. Gere a lista: `npm run base:revisar` mostra pendências e entradas sem revisão.
2. Envie ao revisor (advogado ou despachante para trânsito; contador para tributos) o [`docs/pacote_revisao.md`](pacote_revisao.md),
   com a citação, o texto proposto e a pergunta objetiva de cada entrada.
3. Para cada resposta: `aprovada` (preencha `revisado_por` com nome e papel, e `data_revisao`), `reprovada` (a entrada fica
   bloqueada) ou correção (volta ao passo de atualização).
4. Commit com o nome do revisor e a data na mensagem. Nenhum agente automatizado pode marcar `aprovada`.

## Revisão periódica

A cada `KB_STALE_DAYS`, ou quando uma norma citada mudar: reabrir as fontes, conferir a citação, atualizar `data_verificacao`.
Mudança de especificação técnica (ex.: nova versão do leiaute FEBRABAN) exige também rodar os testes com os vetores novos.

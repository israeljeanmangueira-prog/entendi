# Linha de base — Etapa 0

- Data: 2026-11-25
- Código medido: commit `b03b6b9` (antes das correções da auditoria). Depois das correções (`47af4ab`), a variante B foi refeita e deu **0 diferenças** (resultados, campos, status e vazamentos).
- Conjunto: 36 casos **sintéticos** de `eval/casos/` (29 notificações de multa e 7 que devem ser recusadas: 5 documentos de outro tipo e 2 ilegíveis).
- Ambiente: Windows 11, Node 26.13.1, OCR local (tesseract.js `por`), máquina do desenvolvedor.
- Provedor da variante A: Gemini `gemini-3.5-flash-lite`, plano gratuito (5 pedidos/min, 600/dia no projeto usado), com muitos 503 ("high demand") no dia da medição.

## Comandos

| Comando | Resultado |
|---|---|
| `npm run lint` | sem erros nem avisos |
| `npm run typecheck` | sem erros |
| `npm test` | 86 testes antes das correções; **97** depois (todos passando) |
| `npm run eval` (variante B) | 36/36 casos; `eval/resultados/relatorio-B.md` |
| `npm run eval:a` (A, chamada combinada) | 36/36 casos (2 refeitos após 503); `eval/resultados/relatorio-A-combinado-gemini-3.5-flash-lite.md` |
| `npm run eval:a -- --separado` | 36/36 casos; `eval/resultados/relatorio-A-separado-gemini-3.5-flash-lite.md` |
| `npm audit` | 0 vulnerabilidades em produção; 7 moderadas em dev (cadeia do ESLint) |

A variante A **não foi refeita** depois das correções: a cota gratuita do dia estava quase no fim. As correções não mudam a extração (a variante B confirma 0 diferenças), mas a variante A será medida de novo no checkpoint B.

## Métricas por campo

Formato: **acurácia / campos enviados para conferência / erros silenciosos** (valor errado marcado como `ok`). Base: 29 notificações.

| Campo | B (regras) | A combinada | A separada |
|---|---|---|---|
| orgao_autuador | 69% / 31% / 0 | 93% / 17% / 1* | 97% / 21% / 0 |
| data_infracao | 72% / 41% / 0 | 93% / 24% / 0 | 93% / 24% / 0 |
| data_emissao | 90% / 31% / 0 | 97% / 31% / 0 | 97% / 31% / 0 |
| codigo_infracao | 93% / 21% / 0 | 100% / 21% / 0 | 100% / 21% / 0 |
| descricao | 79% / 31% / 0 | 97% / 17% / 0 | 97% / 17% / 0 |
| valor | 59% / 45% / 0 | 100% / 24% / 0 | 100% / 24% / 0 |
| local | 76% / 34% / 0 | 90% / 21% / 0 | 90% / 21% / 0 |
| prazo_defesa | 72% / 45% / 0 | 90% / 31% / 0 | 90% / 31% / 0 |
| tipo_documento | 100% / 0% / 0 | 100% / 0% / 0 | 100% / 0% / 0 |
| **Média** | **79%** / 31% / 0 | **95%** / 21% / 1* | **96%** / 21% / 0 |

\* np-22: o documento só traz "PREFEITURA MUNICIPAL DE EXEMPLÓPOLIS" no cabeçalho; o gabarito espera a sigla "SMT Exemplópolis". É limitação do comparador, não invenção.

## Recusas, privacidade e verificador

| Métrica | B | A combinada | A separada |
|---|---|---|---|
| Recusa correta (outros e ilegíveis) | 7/7 | 7/7 | 7/7 |
| Recusa indevida de notificação válida | 0/29 | 0/29 | 0/29 |
| Tipo autuação × penalidade correto | 29/29 | 29/29 | 29/29 |
| Inconsistências de data detectadas | 5/5 | 5/5 | 5/5 |
| Itens de PII no texto enviado | 0/234 | 0/234 | 0/234 |
| Afirmações omitidas pelo verificador | 0 de 188 | 1 de 185 | 0 de 191 |

## Latência e consumo

Tempo total por caso (OCR + análise + explicação + espera do limitador), em segundos.

| Métrica | B | A combinada | A separada |
|---|---|---|---|
| p50 | 1,7 | 32,2 | 55,6 |
| p95 | 45,5 | 137,3 | 128,4 |
| Máximo | 46 | **324** | 130 |
| Recusa de documento ilegível (na-30 / na-31) | 46 / 46 | **324** / 47 | 47 / 48 |
| Chamadas ao LLM por documento | 0 | 5,28 | 4,81 |
| Chamadas sem contar as repetições por 503 | 0 | 1,97 | 2,61 |
| Tokens por documento | — | **não medido** | **não medido** |
| Custo por documento | — | não medido (plano gratuito) | não medido |

## Sondagem de PII (24 amostras sintéticas, fora da avaliação)

Antes das correções: 5 vazamentos completos e 2 parciais. Depois: só nome e endereço sem rótulo em minúsculas continuam vazando (limitação conhecida). Detalhes em [`auditoria.md`](auditoria.md), seção 4.

## O que esta linha de base não cobre

- Nenhum documento real (só sintéticos do nosso gerador).
- Tokens e custo por documento (o relatório atual não registra tokens).
- Prompt injection e adulteração de dígito verificador (não há casos).
- Provedor Anthropic (não configurado).

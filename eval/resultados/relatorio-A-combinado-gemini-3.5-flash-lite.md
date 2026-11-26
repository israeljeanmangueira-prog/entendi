# Relatório de avaliação — variante A-combinado-gemini-3.5-flash-lite

- Extrator/LLM: `gemini`
- Data de referência ("hoje"): 2026-11-13
- Casos nas métricas: 36 de 36 (29 notificações, 7 que devem ser recusadas)

## Por campo (notificações suportadas)

Acurácia conta como erro quando o pipeline recusou o documento. **Erro silencioso** = valor errado com status `ok` (o usuário não foi alertado): é a métrica mais perigosa.

| Campo | Acurácia | Baixa confiança / atenção | Erro silencioso |
|---|---|---|---|
| orgao_autuador | 90% (26/29) | 17% (5/29) | 0% (0/29) |
| data_infracao | 93% (27/29) | 24% (7/29) | 0% (0/29) |
| data_emissao | 100% (29/29) | 28% (8/29) | 0% (0/29) |
| codigo_infracao | 100% (29/29) | 21% (6/29) | 0% (0/29) |
| descricao | 97% (28/29) | 17% (5/29) | 0% (0/29) |
| valor | 100% (29/29) | 24% (7/29) | 0% (0/29) |
| local | 90% (26/29) | 21% (6/29) | 0% (0/29) |
| prazo_defesa | 90% (26/29) | 31% (9/29) | 0% (0/29) |
| tipo_documento | 100% (29/29) | 0% (0/29) | 0% (0/29) |

## Classificação e recusa

- Recusa correta (outros documentos e ilegíveis): 100% (7/7)
- Recusa indevida de notificação válida: 0% (0/29)
- Tipo de notificação correto (autuação × penalidade): 100% (29/29)
- Campos com data inconsistente detectados: 100% (5/5)

## Privacidade (PII no texto que sai do servidor)

- Casos com algum vazamento: 0% (0/36)
- Itens de PII vazados: 0% (0/234)

## Explicação (verificador de afirmações)

- Afirmações publicadas: 192; omitidas pelo verificador (após 1 nova tentativa): 0
- Motivos de rejeição: nenhum
- Explicações que caíram nos templates por erro do LLM: 0

## Consumo

- Chamadas ao LLM por documento: 1.56 (análise 0.72 + explicação 0.83)
- Novas tentativas (429/5xx/timeout): 4
- Erros do LLM: nenhum
- Tempo por caso: média 18.8 s, p50 18.0 s, p95 38.6 s (inclui OCR e espera do limitador)
- Tempo até recusar documento ilegível (pior caso): 3.2 s
- Tokens por documento: 1762 de entrada e 673 de saída
- Custo estimado por documento (plano pago): US$ 0.00221 (preços consultados em 2026-11-25)
- Projeção para 10.000 documentos/mês: 15556 chamadas e US$ 22.11

## Casos

| Caso | Esperado | Resultado | OCR | Campos certos | Campos errados |
|---|---|---|---|---|---|
| na-01 — Autuação L1_rotulos limpa png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.93 | 9/9 | — |
| na-02 — Autuação L1_rotulos desfoque jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-03 — Autuação L1_rotulos ruido png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.45 (binarizada) | 8/9 | local |
| na-04 — Autuação L1_rotulos rotacao jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-05 — Autuação L1_rotulos foto jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.78 (binarizada) | 8/9 | data_infracao |
| na-06 — Autuação L1_rotulos limpa pdf_texto | notificacao_autuacao | ok (notificacao_autuacao) | pdf_texto 1 | 9/9 | — |
| na-07 — Autuação L1_rotulos foto pdf_imagem | notificacao_autuacao | ok (notificacao_autuacao) | pdf_tesseract 0.77 | 5/9 | orgao_autuador, data_infracao, descricao, prazo_defesa |
| na-08 — Autuação L2_tabela limpa png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.95 | 9/9 | — |
| na-09 — Autuação L2_tabela baixa_res png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-10 — Autuação L2_tabela jpeg_ruim jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-11 — Autuação L2_tabela limpa pdf_imagem | notificacao_autuacao | ok (notificacao_autuacao) | pdf_tesseract 0.94 | 9/9 | — |
| na-12 — Autuação L3_empilhado limpa png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-13 — Autuação L3_empilhado foto jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.77 (binarizada) | 7/9 | orgao_autuador, local |
| na-14 — Autuação L3_empilhado limpa pdf_texto | notificacao_autuacao | ok (notificacao_autuacao) | pdf_texto 1 | 9/9 | — |
| na-15 — Autuação L4_carta limpa png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 8/9 | prazo_defesa |
| na-16 — Autuação L4_carta desfoque jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.93 | 9/9 | — |
| na-17 — Autuação L4_carta limpa pdf_texto | notificacao_autuacao | ok (notificacao_autuacao) | pdf_texto 1 | 8/9 | prazo_defesa |
| np-18 — Penalidade L1_rotulos limpa png | notificacao_penalidade | ok (notificacao_penalidade) | tesseract 0.94 | 9/9 | — |
| np-19 — Penalidade L1_rotulos foto jpg | notificacao_penalidade | ok (notificacao_penalidade) | tesseract 0.76 (binarizada) | 7/9 | orgao_autuador, local |
| np-20 — Penalidade L2_tabela limpa pdf_texto | notificacao_penalidade | ok (notificacao_penalidade) | pdf_texto 1 | 9/9 | — |
| np-21 — Penalidade L3_empilhado rotacao png | notificacao_penalidade | ok (notificacao_penalidade) | tesseract 0.95 | 9/9 | — |
| np-22 — Penalidade L4_carta limpa png | notificacao_penalidade | ok (notificacao_penalidade) | tesseract 0.94 | 9/9 | — |
| np-23 — Penalidade L2_tabela limpa pdf_imagem | notificacao_penalidade | ok (notificacao_penalidade) | pdf_tesseract 0.94 | 9/9 | — |
| na-24 — Autuação sem código da infração | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-25 — Autuação sem data limite impressa | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.95 | 9/9 | — |
| np-26 — Penalidade sem valor e sem local | notificacao_penalidade | ok (notificacao_penalidade) | tesseract 0.94 | 9/9 | — |
| na-27 — Infração DEPOIS da emissão | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-28 — Prazo termina ANTES da emissão | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-29 — Datas no futuro | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.93 | 9/9 | — |
| outro-01-conta-luz — Conta de energia elétrica | outro | nao_suportado (outro) | tesseract 0.94 | — | — |
| outro-02-crlv — Documento do veículo (CRLV) — tem DETRAN, placa e RENAVAM | outro | nao_suportado (outro) | tesseract 0.72 (binarizada) | — | — |
| outro-03-guia-ipva — Guia de IPVA — tem valor, vencimento e placa | outro | nao_suportado (outro) | pdf_texto 1 | — | — |
| outro-04-recibo-aluguel — Recibo de aluguel | outro | nao_suportado (outro) | tesseract 0.94 | — | — |
| outro-05-notificacao-extrajudicial — Notificação extrajudicial de cobrança (usa a palavra notificação) | outro | nao_suportado (outro) | tesseract 0.95 | — | — |
| na-30 — Foto ilegível L1_rotulos | ilegivel | ilegivel (ilegivel) | erro_ocr_ilegivel  | — | — |
| na-31 — Foto ilegível L3_empilhado | ilegivel | ilegivel (ilegivel) | erro_ocr_ilegivel  | — | — |

⚠ = errado sem alerta (status ok).
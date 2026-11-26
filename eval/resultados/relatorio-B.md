# Relatório de avaliação — variante B

- Extrator/LLM: `heuristico`
- Data de referência ("hoje"): 2026-11-13
- Casos nas métricas: 36 de 36 (29 notificações, 7 que devem ser recusadas)

## Por campo (notificações suportadas)

Acurácia conta como erro quando o pipeline recusou o documento. **Erro silencioso** = valor errado com status `ok` (o usuário não foi alertado): é a métrica mais perigosa.

| Campo | Acurácia | Baixa confiança / atenção | Erro silencioso |
|---|---|---|---|
| orgao_autuador | 69% (20/29) | 31% (9/29) | 0% (0/29) |
| data_infracao | 76% (22/29) | 38% (11/29) | 0% (0/29) |
| data_emissao | 93% (27/29) | 28% (8/29) | 0% (0/29) |
| codigo_infracao | 93% (27/29) | 21% (6/29) | 0% (0/29) |
| descricao | 79% (23/29) | 31% (9/29) | 0% (0/29) |
| valor | 59% (17/29) | 45% (13/29) | 0% (0/29) |
| local | 76% (22/29) | 34% (10/29) | 0% (0/29) |
| prazo_defesa | 72% (21/29) | 45% (13/29) | 0% (0/29) |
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

- Afirmações publicadas: 188; omitidas pelo verificador (após 1 nova tentativa): 0
- Motivos de rejeição: nenhum
- Explicações que caíram nos templates por erro do LLM: 0

## Consumo

- Chamadas ao LLM por documento: 0.00 (análise 0.00 + explicação 0.00)
- Novas tentativas (429/5xx/timeout): 0
- Erros do LLM: nenhum
- Tempo por caso: média 4.2 s, p50 3.8 s, p95 9.3 s (inclui OCR e espera do limitador)
- Tempo até recusar documento ilegível (pior caso): 4.2 s
- Tokens por documento: 0 de entrada e 0 de saída
- Custo estimado por documento (plano pago): US$ 0.00000
- Projeção para 10.000 documentos/mês: 0 chamadas e US$ 0.00

## Casos

| Caso | Esperado | Resultado | OCR | Campos certos | Campos errados |
|---|---|---|---|---|---|
| na-01 — Autuação L1_rotulos limpa png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.93 | 9/9 | — |
| na-02 — Autuação L1_rotulos desfoque jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 8/9 | valor |
| na-03 — Autuação L1_rotulos ruido png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.45 (binarizada) | 3/9 | orgao_autuador, data_infracao, data_emissao, codigo_infracao, valor, local |
| na-04 — Autuação L1_rotulos rotacao jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 8/9 | valor |
| na-05 — Autuação L1_rotulos foto jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.78 (binarizada) | 6/9 | orgao_autuador, data_infracao, valor |
| na-06 — Autuação L1_rotulos limpa pdf_texto | notificacao_autuacao | ok (notificacao_autuacao) | pdf_texto 1 | 9/9 | — |
| na-07 — Autuação L1_rotulos foto pdf_imagem | notificacao_autuacao | ok (notificacao_autuacao) | pdf_tesseract 0.77 | 3/9 | orgao_autuador, data_infracao, data_emissao, descricao, valor, prazo_defesa |
| na-08 — Autuação L2_tabela limpa png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.95 | 9/9 | — |
| na-09 — Autuação L2_tabela baixa_res png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 8/9 | valor |
| na-10 — Autuação L2_tabela jpeg_ruim jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-11 — Autuação L2_tabela limpa pdf_imagem | notificacao_autuacao | ok (notificacao_autuacao) | pdf_tesseract 0.94 | 9/9 | — |
| na-12 — Autuação L3_empilhado limpa png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 8/9 | prazo_defesa |
| na-13 — Autuação L3_empilhado foto jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.77 (binarizada) | 3/9 | orgao_autuador, codigo_infracao, descricao, valor, local, prazo_defesa |
| na-14 — Autuação L3_empilhado limpa pdf_texto | notificacao_autuacao | ok (notificacao_autuacao) | pdf_texto 1 | 8/9 | prazo_defesa |
| na-15 — Autuação L4_carta limpa png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 3/9 | orgao_autuador, data_infracao, descricao, valor, local, prazo_defesa |
| na-16 — Autuação L4_carta desfoque jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.93 | 3/9 | orgao_autuador, data_infracao, descricao, valor, local, prazo_defesa |
| na-17 — Autuação L4_carta limpa pdf_texto | notificacao_autuacao | ok (notificacao_autuacao) | pdf_texto 1 | 3/9 | orgao_autuador, data_infracao, descricao, valor, local, prazo_defesa |
| np-18 — Penalidade L1_rotulos limpa png | notificacao_penalidade | ok (notificacao_penalidade) | tesseract 0.94 | 9/9 | — |
| np-19 — Penalidade L1_rotulos foto jpg | notificacao_penalidade | ok (notificacao_penalidade) | tesseract 0.76 (binarizada) | 6/9 | orgao_autuador, valor, local |
| np-20 — Penalidade L2_tabela limpa pdf_texto | notificacao_penalidade | ok (notificacao_penalidade) | pdf_texto 1 | 9/9 | — |
| np-21 — Penalidade L3_empilhado rotacao png | notificacao_penalidade | ok (notificacao_penalidade) | tesseract 0.95 | 8/9 | prazo_defesa |
| np-22 — Penalidade L4_carta limpa png | notificacao_penalidade | ok (notificacao_penalidade) | tesseract 0.94 | 4/9 | orgao_autuador, data_infracao, descricao, valor, local |
| np-23 — Penalidade L2_tabela limpa pdf_imagem | notificacao_penalidade | ok (notificacao_penalidade) | pdf_tesseract 0.94 | 9/9 | — |
| na-24 — Autuação sem código da infração | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-25 — Autuação sem data limite impressa | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.95 | 9/9 | — |
| np-26 — Penalidade sem valor e sem local | notificacao_penalidade | ok (notificacao_penalidade) | tesseract 0.94 | 9/9 | — |
| na-27 — Infração DEPOIS da emissão | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-28 — Prazo termina ANTES da emissão | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-29 — Datas no futuro | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.93 | 9/9 | — |
| outro-01-conta-luz — Conta de energia elétrica | outro | plugin_generico (outro) | tesseract 0.94 | — | — |
| outro-02-crlv — Documento do veículo (CRLV) — tem DETRAN, placa e RENAVAM | outro | plugin_generico (outro) | tesseract 0.72 (binarizada) | — | — |
| outro-03-guia-ipva — Guia de IPVA — tem valor, vencimento e placa | outro | plugin_generico (outro) | pdf_texto 1 | — | — |
| outro-04-recibo-aluguel — Recibo de aluguel | outro | plugin_generico (outro) | tesseract 0.94 | — | — |
| outro-05-notificacao-extrajudicial — Notificação extrajudicial de cobrança (usa a palavra notificação) | outro | plugin_generico (outro) | tesseract 0.95 | — | — |
| na-30 — Foto ilegível L1_rotulos | ilegivel | ilegivel (ilegivel) | erro_ocr_ilegivel  | — | — |
| na-31 — Foto ilegível L3_empilhado | ilegivel | ilegivel (ilegivel) | erro_ocr_ilegivel  | — | — |

⚠ = errado sem alerta (status ok).
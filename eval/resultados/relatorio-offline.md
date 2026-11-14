# Relatório de avaliação — modo offline

- Extrator/LLM: `heuristico`
- Data de referência ("hoje"): 2026-11-13
- Casos: 36 (29 notificações, 7 que devem ser recusadas)

## Por campo (notificações suportadas)

Acurácia conta como erro quando o pipeline recusou o documento. **Erro silencioso** = valor errado com status `ok` (o usuário não foi alertado): é a métrica mais perigosa.

| Campo | Acurácia | Baixa confiança / atenção | Erro silencioso |
|---|---|---|---|
| orgao_autuador | 76% (22/29) | 21% (6/28) | 0% (0/28) |
| data_infracao | 72% (21/29) | 36% (10/28) | 0% (0/28) |
| data_emissao | 79% (23/29) | 29% (8/28) | 0% (0/28) |
| codigo_infracao | 83% (24/29) | 18% (5/28) | 0% (0/28) |
| descricao | 69% (20/29) | 29% (8/28) | 0% (0/28) |
| valor | 59% (17/29) | 43% (12/28) | 0% (0/28) |
| local | 69% (20/29) | 29% (8/28) | 4% (1/28) |
| prazo_defesa | 66% (19/29) | 39% (11/28) | 0% (0/28) |
| tipo_documento | 97% (28/29) | 0% (0/28) | 0% (0/28) |

## Classificação e recusa

- Recusa correta (outros documentos e ilegíveis): 100% (7/7)
- Recusa indevida de notificação válida: 3% (1/29)
- Tipo de notificação correto (autuação × penalidade): 97% (28/29)

## Datas inconsistentes

- Campos inconsistentes detectados: 100% (5/5) em 3 casos

## Privacidade (PII no texto enviado ao LLM)

- Casos com algum vazamento: 8% (3/36)
- Itens de PII vazados: 1% (3/234)

| Caso | Vazou (tipo do dado) |
|---|---|
| na-05 (Autuação L1_rotulos foto jpg) | nome |
| na-13 (Autuação L3_empilhado foto jpg) | nome |
| outro-02-crlv (Documento do veículo (CRLV) — tem DETRAN, placa e RENAVAM) | nome |

## Explicação (verificador de afirmações)

- Afirmações publicadas: 160; omitidas pelo verificador (após 1 nova tentativa): 0
- Motivos de rejeição: nenhum

## Casos

| Caso | Esperado | Resultado | OCR | Campos certos | Campos errados |
|---|---|---|---|---|---|
| na-01 — Autuação L1_rotulos limpa png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.93 | 9/9 | — |
| na-02 — Autuação L1_rotulos desfoque jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 8/9 | valor |
| na-03 — Autuação L1_rotulos ruido png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.31 | 1/9 | orgao_autuador, data_infracao, data_emissao, codigo_infracao, descricao, valor, local, prazo_defesa |
| na-04 — Autuação L1_rotulos rotacao jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 7/9 | data_emissao, valor |
| na-05 — Autuação L1_rotulos foto jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.37 | 3/9 | data_emissao, codigo_infracao, descricao, valor, local⚠, prazo_defesa |
| na-06 — Autuação L1_rotulos limpa pdf_texto | notificacao_autuacao | ok (notificacao_autuacao) | pdf_texto 1 | 9/9 | — |
| na-07 — Autuação L1_rotulos foto pdf_imagem | notificacao_autuacao | ok (notificacao_autuacao) | pdf_tesseract 0.3 | 1/9 | orgao_autuador, data_infracao, data_emissao, codigo_infracao, descricao, valor, local, prazo_defesa |
| na-08 — Autuação L2_tabela limpa png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.95 | 9/9 | — |
| na-09 — Autuação L2_tabela baixa_res png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 8/9 | valor |
| na-10 — Autuação L2_tabela jpeg_ruim jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-11 — Autuação L2_tabela limpa pdf_imagem | notificacao_autuacao | ok (notificacao_autuacao) | pdf_tesseract 0.94 | 9/9 | — |
| na-12 — Autuação L3_empilhado limpa png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 8/9 | prazo_defesa |
| na-13 — Autuação L3_empilhado foto jpg | notificacao_autuacao | ilegivel (ilegivel) | tesseract 0.27 | — | — |
| na-14 — Autuação L3_empilhado limpa pdf_texto | notificacao_autuacao | ok (notificacao_autuacao) | pdf_texto 1 | 8/9 | prazo_defesa |
| na-15 — Autuação L4_carta limpa png | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 3/9 | orgao_autuador, data_infracao, descricao, valor, local, prazo_defesa |
| na-16 — Autuação L4_carta desfoque jpg | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.93 | 3/9 | orgao_autuador, data_infracao, descricao, valor, local, prazo_defesa |
| na-17 — Autuação L4_carta limpa pdf_texto | notificacao_autuacao | ok (notificacao_autuacao) | pdf_texto 1 | 3/9 | orgao_autuador, data_infracao, descricao, valor, local, prazo_defesa |
| np-18 — Penalidade L1_rotulos limpa png | notificacao_penalidade | ok (notificacao_penalidade) | tesseract 0.94 | 9/9 | — |
| np-19 — Penalidade L1_rotulos foto jpg | notificacao_penalidade | ok (notificacao_penalidade) | tesseract 0.4 | 4/9 | data_emissao, codigo_infracao, descricao, valor, local |
| np-20 — Penalidade L2_tabela limpa pdf_texto | notificacao_penalidade | ok (notificacao_penalidade) | pdf_texto 1 | 9/9 | — |
| np-21 — Penalidade L3_empilhado rotacao png | notificacao_penalidade | ok (notificacao_penalidade) | tesseract 0.94 | 7/9 | data_infracao, prazo_defesa |
| np-22 — Penalidade L4_carta limpa png | notificacao_penalidade | ok (notificacao_penalidade) | tesseract 0.94 | 4/9 | orgao_autuador, data_infracao, descricao, valor, local |
| np-23 — Penalidade L2_tabela limpa pdf_imagem | notificacao_penalidade | ok (notificacao_penalidade) | pdf_tesseract 0.94 | 9/9 | — |
| na-24 — Autuação sem código da infração | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-25 — Autuação sem data limite impressa | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.95 | 9/9 | — |
| np-26 — Penalidade sem valor e sem local | notificacao_penalidade | ok (notificacao_penalidade) | tesseract 0.94 | 9/9 | — |
| na-27 — Infração DEPOIS da emissão | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-28 — Prazo termina ANTES da emissão | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.94 | 9/9 | — |
| na-29 — Datas no futuro | notificacao_autuacao | ok (notificacao_autuacao) | tesseract 0.93 | 9/9 | — |
| outro-01-conta-luz — Conta de energia elétrica | outro | nao_suportado (outro) | tesseract 0.94 | — | — |
| outro-02-crlv — Documento do veículo (CRLV) — tem DETRAN, placa e RENAVAM | outro | nao_suportado (outro) | tesseract 0.34 | — | — |
| outro-03-guia-ipva — Guia de IPVA — tem valor, vencimento e placa | outro | nao_suportado (outro) | pdf_texto 1 | — | — |
| outro-04-recibo-aluguel — Recibo de aluguel | outro | nao_suportado (outro) | tesseract 0.9 | — | — |
| outro-05-notificacao-extrajudicial — Notificação extrajudicial de cobrança (usa a palavra notificação) | outro | nao_suportado (outro) | tesseract 0.95 | — | — |
| na-30 — Foto ilegível L1_rotulos | ilegivel | ilegivel (ilegivel) | erro_ocr_tempo  | — | — |
| na-31 — Foto ilegível L3_empilhado | ilegivel | ilegivel (ilegivel) | erro_ocr_tempo  | — | — |

⚠ = errado sem alerta (status ok).

Tempo médio por caso: 6.8 s
# Comparação A × B

A = OCR local + Gemini. B = OCR local + regex/templates, sem Gemini. Mesmos casos, mesmo OCR, mesma redação e mesmas regras.

| Métrica | B (heuristico) | A-combinado-gemini-3.5-flash-lite (gemini) |
|---|---|---|
| Casos concluídos | 36/36 | 36/36 |
| Excluídos por API indisponível | 0 | 0 |
| Acurácia: orgao_autuador | 69% (20/29) | 90% (26/29) |
| Acurácia: data_infracao | 76% (22/29) | 93% (27/29) |
| Acurácia: data_emissao | 93% (27/29) | 100% (29/29) |
| Acurácia: codigo_infracao | 93% (27/29) | 100% (29/29) |
| Acurácia: descricao | 79% (23/29) | 97% (28/29) |
| Acurácia: valor | 59% (17/29) | 100% (29/29) |
| Acurácia: local | 76% (22/29) | 90% (26/29) |
| Acurácia: prazo_defesa | 72% (21/29) | 90% (26/29) |
| Acurácia: tipo_documento | 100% (29/29) | 100% (29/29) |
| **Acurácia média (todos os campos)** | 80% (208/261) | 95% (249/261) |
| **Erro silencioso (todos os campos)** | 0% (0/261) | 0% (0/261) |
| Campos enviados para conferência | 30% (79/261) | 20% (53/261) |
| Recusa correta | 100% (7/7) | 100% (7/7) |
| Recusa indevida | 0% (0/29) | 0% (0/29) |
| Tipo autuação × penalidade | 100% (29/29) | 100% (29/29) |
| Inconsistências detectadas | 100% (5/5) | 100% (5/5) |
| Afirmações omitidas pelo verificador | 0 de 188 | 0 de 192 |
| Chamadas ao LLM por documento | 0.00 | 1.56 |
| Erros do LLM | nenhum | nenhum |
| Tempo médio por caso | 4.6 s | 18.8 s |
| Latência p50 / p95 | 3.4 s / 15.8 s | 18.0 s / 38.6 s |
| Recusa de ilegível (pior caso) | 4.2 s | 3.2 s |
| Tokens por documento (entrada / saída) | 0 / 0 | 1762 / 673 |
| Custo por documento (plano pago) | US$ 0.00000 | US$ 0.00221 |
| Custo para 10.000 docs/mês | US$ 0.00 | US$ 22.11 |

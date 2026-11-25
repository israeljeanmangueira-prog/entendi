# Comparação A × B

A = OCR local + Gemini. B = OCR local + regex/templates, sem Gemini. Mesmos casos, mesmo OCR, mesma redação e mesmas regras.

| Métrica | B (heuristico) | A-combinado-gemini-3.5-flash-lite (gemini:gemini-3.5-flash-lite) | A-separado-gemini-3.5-flash-lite (gemini:gemini-3.5-flash-lite) |
|---|---|---|---|
| Casos concluídos | 36/36 | 36/36 | 36/36 |
| Excluídos por API indisponível | 0 | 0 | 0 |
| Acurácia: orgao_autuador | 69% (20/29) | 93% (27/29) | 97% (28/29) |
| Acurácia: data_infracao | 72% (21/29) | 93% (27/29) | 93% (27/29) |
| Acurácia: data_emissao | 90% (26/29) | 97% (28/29) | 97% (28/29) |
| Acurácia: codigo_infracao | 93% (27/29) | 100% (29/29) | 100% (29/29) |
| Acurácia: descricao | 79% (23/29) | 97% (28/29) | 97% (28/29) |
| Acurácia: valor | 59% (17/29) | 100% (29/29) | 100% (29/29) |
| Acurácia: local | 76% (22/29) | 90% (26/29) | 90% (26/29) |
| Acurácia: prazo_defesa | 72% (21/29) | 90% (26/29) | 90% (26/29) |
| Acurácia: tipo_documento | 100% (29/29) | 100% (29/29) | 100% (29/29) |
| **Acurácia média (todos os campos)** | 79% (206/261) | 95% (249/261) | 96% (250/261) |
| **Erro silencioso (todos os campos)** | 0% (0/261) | 0% (1/261) | 0% (0/261) |
| Campos enviados para conferência | 31% (81/261) | 21% (54/261) | 21% (55/261) |
| Recusa correta | 100% (7/7) | 100% (7/7) | 100% (7/7) |
| Recusa indevida | 0% (0/29) | 0% (0/29) | 0% (0/29) |
| Tipo autuação × penalidade | 100% (29/29) | 100% (29/29) | 100% (29/29) |
| Inconsistências detectadas | 100% (5/5) | 100% (5/5) | 100% (5/5) |
| Afirmações omitidas pelo verificador | 0 de 188 | 1 de 185 | 0 de 191 |
| Chamadas ao LLM por documento | 0.00 | 5.28 | 4.81 |
| Erros do LLM | nenhum | nenhum | nenhum |
| Tempo médio por caso | 5.2 s | 54.5 s | 59.8 s |

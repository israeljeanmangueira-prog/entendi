# Avaliação

## Conjunto de casos

`npm run eval:gerar` cria **36 notificações sintéticas** em `eval/casos/` com o gabarito em `eval/casos/gabarito.json`.
Todos os dados são fictícios: nomes e endereços inventados, CPFs, CNHs e RENAVAMs com dígito verificador válido e números aleatórios.
A geração é determinística (semente fixa).

| Grupo | Casos | Variações |
|---|---|---|
| Notificação de autuação | 17 | 4 layouts (rótulo: valor, tabela em 2 colunas, rótulo em cima do valor, carta corrida) × qualidade (limpa, desfoque, ruído, rotação, baixa resolução, JPEG ruim, "foto" inclinada e escura) × formato (PNG, JPG, PDF com texto, PDF escaneado) |
| Notificação de penalidade | 6 | layouts e formatos variados |
| Campos ausentes | 3 | sem código; sem data limite; sem valor e sem local |
| Datas inconsistentes | 3 | infração depois da emissão; prazo antes da emissão; datas no futuro |
| Outros documentos (devem ser recusados) | 5 | conta de luz, CRLV (tem DETRAN/placa), guia de IPVA (tem valor/vencimento/placa), recibo, notificação extrajudicial (usa a palavra "notificação") |
| Ilegíveis (devem ser recusados) | 2 | foto com resolução muito baixa, desfoque forte e ruído |

Os pares código/descrição/valor das infrações nos casos são **inventados para teste**. Não são referência jurídica.

## Rodar

```bash
npm run eval                     # offline: OCR + redação reais, extrator heurístico (sem rede, sem custo)
npm run eval:live                # LLM real (precisa de ANTHROPIC_API_KEY e ANTHROPIC_MODEL)
npm run eval:live -- --visao     # LLM real + imagem tarjada (VISION_MODE=redacted_image)
npx tsx eval/run.ts --offline --caso=na-01   # um caso só
```

O relatório vai para `eval/resultados/relatorio-<modo>.md` (e `.json` com os detalhes por caso).

## Métricas

- **Acurácia por campo**: valor normalizado igual ao gabarito (datas e valores exatos, código pelos dígitos, órgão por sigla, descrição e local por ≥80% das palavras). Recusa indevida conta como erro.
- **Baixa confiança / atenção**: campo enviado para conferência (status diferente de `ok`).
- **Erro silencioso**: campo errado com status `ok`, ou seja, sem nenhum alerta ao usuário. É a métrica mais importante para a segurança do usuário, porque a tela de confirmação só protege quando o erro é sinalizado.
- **Recusa correta**: documentos de outro tipo recusados como "não suportado" e documentos ilegíveis recusados.
- **Inconsistências detectadas**: campos com data incoerente marcados como inconsistentes.
- **Vazamento de PII**: algum dado pessoal do gabarito aparece no texto que seria enviado ao LLM.
- **Verificador**: afirmações publicadas × omitidas e motivos (a explicação roda com os campos do gabarito, simulando a confirmação correta pelo usuário).

O modo offline mede OCR, redação, regras e o pipeline completo com um extrator por regex. Ele **não mede a qualidade do LLM**. Os números do LLM vêm do modo `--live`.

## Resultados obtidos (2026-11-13)

### Modo offline (extrator heurístico, sem LLM): `resultados/relatorio-offline.md`

| Campo | Acurácia | Atenção (vai para conferência) | Erro silencioso |
|---|---|---|---|
| orgao_autuador | 76% | 21% | 0% |
| data_infracao | 72% | 36% | 0% |
| data_emissao | 79% | 29% | 0% |
| codigo_infracao | 83% | 18% | 0% |
| descricao | 69% | 29% | 0% |
| valor | 59% | 43% | 0% |
| local | 69% | 29% | 4% (1 caso) |
| prazo_defesa | 66% | 39% | 0% |
| tipo_documento | 97% | 0% | 0% |

- Recusa correta (outros documentos e ilegíveis): **7/7**. Recusa indevida de notificação válida: **1/29** (foto escura, OCR 27%).
- Datas inconsistentes detectadas: **5/5** campos.
- PII no texto que seria enviado: **3/36 casos, 3/234 itens** (todos nomes em fotos ruins/CRLV). Antes do reforço da redação eram 13/36 casos.
  A métrica é conservadora: no caso recusado na pré-checagem (na-13), nada chegou a ser enviado.
- Verificador: 160 afirmações publicadas, 0 omitidas (o heurístico só reproduz textos da base, então isso valida o encanamento, não o LLM).

### Modo live (LLM): **ainda não executado**, falta `ANTHROPIC_API_KEY` neste ambiente.
Sem esse número **o MVP não deve ser considerado pronto**: a acurácia do LLM na extração, a taxa de erro silencioso
com o LLM e a taxa de afirmações rejeitadas pelo verificador só aparecem no modo live.

### Onde falha (modos de falha observados)

1. **Foto escura / com ruído** (na-03, na-05, na-07, np-19): OCR com confiança de 30 a 40% produz texto corrompido; acurácia cai para 1–4 de 9 campos.
   Os campos errados quase sempre vão para "atenção", mas **texto com erro de OCR (ex.: "Mareónal Deddol") passa como `ok`** quando o extrator tem confiança alta.
   Melhoria sugerida: rebaixar a confiança do campo pela confiança da linha de OCR de onde veio o trecho.
2. **Carta em texto corrido** (L4): sem rótulos, o extrator heurístico perde datas, valor e prazo (3–4 de 9). É o caso em que o LLM deve ajudar mais.
3. **OCR travando em imagem só com ruído**: antes do limite de 45 s, um caso ficou mais de 7 min em CPU. Agora vira "ilegível".
   Em uma rodada concorrente, o limite também cortou uma imagem boa (na-04): **sob carga o limite pode recusar documentos legíveis**. É preciso uma fila e um limite por requisição em produção.
4. **PII residual**: nomes sem rótulo reconhecível (OCR destrói o rótulo "Nome:" ou documento de outro tipo com layout próprio). A redação por regex nunca vai chegar a 0%.

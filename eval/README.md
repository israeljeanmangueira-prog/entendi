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
npm run eval                         # variante B: OCR local + regex/templates (sem rede, sem custo)
npm run eval:a                       # variante A: OCR local + Gemini, classificar+extrair numa chamada
npm run eval:a -- --separado         # variante A com classificar e extrair separados
npm run eval:comparar                # junta tudo em resultados/comparacao.md
npx tsx eval/run.ts --caso=na-01     # um caso só (B); para A: npm run eval:a -- --caso=na-01
```

- **Retomável**: cada caso concluído vai para `resultados/checkpoint-<variante>.json` (fora do git). Se a cota diária
  do Gemini acabar, o script para com código 3, guarda o progresso e a próxima execução continua do caso seguinte.
  `--recomecar` ignora o checkpoint.
- **Respeita o limite**: usa o mesmo limitador do app (`GEMINI_RPM`/`GEMINI_RPD` do `.env.local`). No eval, ele espera
  a vaga (até 10 min) em vez de cair no modo de regras.
- **Custo**: cerca de 2 a 3 chamadas por notificação (análise + explicação, + 1 se o verificador pedir nova tentativa),
  1 por documento recusado e 0 para ilegíveis barrados na pré-checagem. São ~80 a 100 chamadas por rodada completa da variante A.
- Só documentos sintéticos. No plano gratuito, o Google pode usar o que for enviado.

O relatório vai para `resultados/relatorio-<variante>.md` (e `.json` com os detalhes por caso).

## Métricas

- **Acurácia por campo**: valor normalizado igual ao gabarito (datas e valores exatos, código pelos dígitos, órgão por sigla, descrição e local por ≥80% das palavras). Recusa indevida conta como erro.
- **Baixa confiança / atenção**: campo enviado para conferência (status diferente de `ok`).
- **Erro silencioso**: campo errado com status `ok`, ou seja, sem nenhum alerta ao usuário. É a métrica mais importante para a segurança do usuário, porque a tela de confirmação só protege quando o erro é sinalizado.
- **Recusa correta**: documentos de outro tipo recusados como "não suportado" e documentos ilegíveis recusados.
- **Inconsistências detectadas**: campos com data incoerente marcados como inconsistentes.
- **Vazamento de PII**: algum dado pessoal do gabarito aparece no texto que seria enviado ao LLM.
- **Consumo**: chamadas ao LLM por documento (análise e explicação), novas tentativas e erros por tipo.
- **Verificador**: afirmações publicadas × omitidas e motivos (a explicação roda com os campos do gabarito, simulando a confirmação correta pelo usuário).

A variante B mede OCR, redação, regras e o pipeline completo com o extrator por regex (o mesmo que o app usa como fallback). A variante A troca só a classificação, a extração e a explicação pelo Gemini. A diferença entre as duas mostra se o LLM compensa.

## Resultados obtidos

### Variante B (OCR local + regex/templates, sem Gemini): `resultados/relatorio-B.md` — 2026-11-25

Três rodadas sobre os mesmos 36 casos, para separar o efeito de cada mudança:

| Métrica | 13/11 (antes) | 25/11 só OCR novo¹ | **25/11 OCR + regras novas²** |
|---|---|---|---|
| Acurácia: orgao_autuador | 76% | 69% | 69% |
| Acurácia: data_infracao | 72% | 72% | 72% |
| Acurácia: data_emissao | 79% | 90% | 90% |
| Acurácia: codigo_infracao | 83% | 93% | 93% |
| Acurácia: descricao | 69% | 79% | 79% |
| Acurácia: valor | 59% | 59% | 59% |
| Acurácia: local | 69% | 76% | 76% |
| Acurácia: prazo_defesa | 66% | 72% | 72% |
| Acurácia: tipo_documento | 97% | 100% | 100% |
| **Erro silencioso (campos errados com status ok)** | 1 | 4 | **0** |
| Campos enviados para conferência (média) | 29% | 27% | 31% |
| Recusa correta (outros e ilegíveis) | 7/7 | 7/7 | 7/7 |
| Recusa indevida de notificação válida | 1/29 | 0/29 | 0/29 |
| Inconsistências de data detectadas | 5/5 | 5/5 | 5/5 |
| Casos com PII no texto enviado | 3/36 | 0/36 | 0/36 |
| Tempo médio por caso | — | 6,6 s | 5,2 s |

¹ Variantes de OCR quando a 1ª leitura fica abaixo de 70% de confiança (mediana + binarização, rotações).
² Regra de nomes em caixa alta sem rótulo + rebaixamento de campos pela confiança do OCR
  (linha de origem < 0,85 ou média do documento < 0,80 → o campo vai para conferência).

Leitura dos números:

- O OCR novo recuperou documentos (na-13, foto escura, deixou de ser recusada) e melhorou 6 campos, mas **criou erros
  silenciosos**: texto lido com erro ("peixar" por "Deixar", "pER-PR" por "DER-PR", "sSp-070, km 234") passava como `ok`.
  O rebaixamento pela confiança do OCR zerou esses casos, ao custo de mais campos para o usuário conferir em fotos ruins.
- `orgao_autuador` caiu de 76% para 69%: em fotos em que antes o OCR falhava (e o campo vinha vazio), agora vem um valor
  parcialmente errado, sempre marcado para conferência.
- O vazamento de PII zerou já com o OCR novo (o rótulo "Nome:" passou a ser lido). A regra de nomes em caixa alta
  não mudou nenhuma métrica deste conjunto (nenhum campo legítimo foi mascarado). Ela é coberta por testes com nomes
  que não estão no gerador, mas **a redação por regex nunca vai chegar a 0% no mundo real**: nome em minúsculas sem
  rótulo, por exemplo, escapa (há um teste que documenta isso).
- O verificador publicou 188 afirmações e omitiu 0. Isso valida o encanamento, não o LLM: na variante B as afirmações
  são os próprios textos da base.

### Variante A (OCR local + Gemini): **ainda não executada**

Falta `GEMINI_API_KEY` neste ambiente. Sem esses números **não dá para dizer se o Gemini compensa** nem escolher
entre chamada combinada e separada: o padrão `GEMINI_CLASSIFICAR_E_EXTRAIR_JUNTOS=true` é provisório.
Para rodar: `npm run eval:a`, `npm run eval:a -- --separado` e `npm run eval:comparar`.

### Onde falha (modos de falha observados)

1. **Fotos ruins** (na-03 com ruído, na-07 PDF de foto, na-13 e np-19 fotos escuras): mesmo com as variantes de OCR,
   acertam 3 a 6 de 9 campos. Agora vão para conferência em vez de passar como certos, mas o usuário terá que
   digitar quase tudo. Falta correção de perspectiva.
2. **Valor** é o campo mais fraco (59%): o regex depende do rótulo "Valor" na mesma linha. É onde o LLM deve ajudar mais.
3. **Carta em texto corrido** (layout L4): sem rótulos, o extrator por regex perde datas, valor e prazo.
4. **OCR travando em imagem só com ruído**: o limite de 45 s por imagem transforma isso em "ilegível". Sob carga
   concorrente, o limite pode cortar uma imagem boa: em produção é preciso fila e limite por requisição.
5. **Os casos são sintéticos e o gerador é nosso**: as regras (inclusive a de nomes) podem estar ajustadas demais a
   estes layouts. Antes de uso real, é preciso avaliar com notificações reais anonimizadas, em ambiente pago e com consentimento.

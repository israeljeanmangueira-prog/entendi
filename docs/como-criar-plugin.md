# Como criar um plugin de documento

Um plugin ensina o Entendi a reconhecer, extrair, conferir e explicar **um tipo de documento**. O contrato está em
[`lib/plugins/tipos.ts`](../lib/plugins/tipos.ts) (`DocumentPlugin`). Exemplos completos:

| Exemplo | Quando copiar |
|---|---|
| [`boleto_bancario`](../lib/plugins/boleto_bancario/index.ts) | dados verificáveis por código (VERDE), sem LLM |
| [`guia_arrecadacao`](../lib/plugins/guia_arrecadacao/index.ts) | código + tipo por sinais do texto |
| [`multa_transito`](../lib/plugins/multa_transito/index.ts) | regras primeiro + LLM para campos incertos + base curada (AMARELO) |
| [`generico`](../lib/plugins/generico/index.ts) | resumo com trecho literal (CINZA) |

## Passo a passo (exemplo: NF-e, ver o stub em [`docs/plugins/futuros.md`](plugins/futuros.md))

1. **Confirme a especificação oficial vigente** (no caso, o MOC da NF-e) e guarde URL, versão e data. Não implemente de memória.
   Escreva os testes com os **exemplos oficiais** primeiro (como em [`tests/febraban.test.ts`](../tests/febraban.test.ts)).
2. **Validadores puros** em `lib/documentos/<tema>.ts`: sem I/O, sem LLM. Cálculo de DV, datas e somas ficam aqui.
   Adicione testes de propriedade com `fast-check` (gerar válidos, corromper 1 dígito, conferir a detecção).
3. **Escolha o nível de risco** (seção 6): VERDE só se tudo o que for afirmado puder ser conferido por código.
4. **Crie `lib/plugins/<id>/index.ts`** exportando um `DocumentPlugin`:
   - `classifySignals`: padrões no texto normalizado (sem acento, minúsculo) e/ou `codigo: "boleto" | "arrecadacao"`.
     Sinal forte tem peso maior. Empate: vence a ordem em `PLUGINS`.
   - `extract(ctx, s)`: **regras primeiro**. Use `ctx.ocr.texto` só para leitura local; o que for ao LLM tem de ser `ctx.red.texto`
     (tipo `MaskedText`) e só quando `s.temProvedor`. Devolva `{ reconhecido, tipo, dados: { campos, … } }`.
     Campos com `campo(rotulo, formato, fonte, valor)`: `fonte: "codigo"` não é editável; o que veio do OCR é.
   - `validate(dados, ctx)`: achados **verificáveis**, ditos como fato. Antes da confirmação, o que depende de OCR é `atencao`;
     `alerta` fica para o que é certo (DV de código lido da imagem) ou para depois da confirmação.
   - `explicarDocumento(tipo, confirmados, { hoje, base })`: refaz os cálculos a partir dos campos **confirmados** e devolve
     `afirmacoes[{ texto, tipo, ref }]`. Toda afirmação `base` aponta para entrada **utilizável**; `campo`/`calculo`, para um campo.
   - Nada de "você deve", "pague", "recorra", "ilegal", "indevido" (o teste de pagamentos verifica).
5. **Base curada**: crie entradas em `knowledge/<dominio>/` com `condicoes.tipo_documento: [<tipo>]`. Comece com `a_verificar`;
   só vira `verificado_fonte` com citação literal de fonte lida; **nunca** marque `aprovada` sem o revisor humano.
6. **Registre** em [`lib/plugins/registro.ts`](../lib/plugins/registro.ts) (`PLUGINS`). Ele já pode ser desligado com `FEATURE_<ID>=false`.
7. **Tela**: plugins de documento usam [`ConfirmacaoDocumento`](../components/ConfirmacaoDocumento.tsx) e
   [`ResultadoDocumento`](../components/ResultadoDocumento.tsx) sem mudança — os rótulos vêm dos campos.
8. **Avaliação**: acrescente ≥ 30 casos sintéticos em [`eval/plugins/gerar.ts`](../eval/plugins/gerar.ts), com adversos
   (DV adulterado, divergência código × impresso, tipo errado, ilegível, injeção) e rode `npm run eval:plugins` (e `:a`).
9. **Stub**: remova a entrada de [`lib/plugins/stubs.ts`](../lib/plugins/stubs.ts) e regenere `docs/plugins/futuros.md`.

## Checklist de revisão

- [ ] Fonte oficial citada no topo do arquivo, com data da consulta
- [ ] Vetores oficiais nos testes; property-based nos DVs
- [ ] Nenhum texto do documento vai ao LLM sem passar por `redigir()`
- [ ] Achados como fato; nada de recomendação
- [ ] `npm run ci` verde e eval com números no PR

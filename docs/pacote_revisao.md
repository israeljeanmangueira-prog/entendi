# Pacote de revisão — base de conhecimento do Entendi (trânsito)

**Para:** advogado(a) ou despachante de trânsito que vai revisar o conteúdo.
**Data:** 26/11/2026. **Arquivo revisado:** `knowledge/transito/multas.yaml` (e `knowledge/geral/geral.yaml`).

## Como usar este pacote

O Entendi explica notificações de multa em linguagem simples. Ele **só pode afirmar** o que estiver numa entrada desta
base com status `verificado_fonte`, e mostra ao usuário "conteúdo ainda não revisado por profissional" enquanto a
revisão humana não for `aprovada`.

Para cada item, pedimos:

1. **Aprovar, corrigir ou reprovar** o texto em linguagem simples (ele não pode dizer nada além da citação).
2. Responder às **perguntas objetivas**.
3. Quem aprovar: informar **nome e papel** (ex.: "Fulana de Tal, advogada OAB/XX nº ...") e a **data**. Esses dados vão
   nos campos `revisado_por` e `data_revisao`; sem eles o sistema não aceita "aprovada".

Nenhum item abaixo foi promovido automaticamente. As citações foram lidas por ferramenta automatizada nas páginas
oficiais em 26/11/2026; trechos marcados com `[...]` foram lidos parcialmente e precisam ser conferidos na íntegra.

---

## Parte A — 9 itens pendentes (`a_verificar`): o app NÃO usa hoje

### A1. Prazo para o órgão expedir a notificação de autuação — `transito.autuacao.prazo_expedicao`

- **Texto proposto:** "O órgão de trânsito tem até 30 dias, contados da data da infração, para expedir (enviar) a
  notificação de autuação. Se não expedir nesse prazo, o auto de infração é arquivado."
- **Fontes:** Res. CONTRAN 918/2022, art. 4º, caput e § 1º (versão compilada no gov.br); CTB, art. 281, § 1º, II.
- **Citação:** Res. 918, art. 4º: "o órgão autuador expedirá, no prazo máximo de 30 (trinta) dias contados da data do
  cometimento da infração, a NA dirigida ao proprietário do veículo" [...] "§ 1º A não expedição da NA no prazo previsto
  no caput ensejará o arquivamento do AIT."
- **Por que estava em dúvida:** o CTB não diz de quando os 30 dias contam; a Res. 918 diz (data da infração).
- **Perguntas:**
  1. A Res. 918/2022, art. 4º, está vigente com essa redação (considerando a Res. 991/2023)? Sim / Não
  2. Hoje o app compara a **data de emissão impressa** com a data da infração e mostra só um "ponto de atenção" (nunca
     diz que a multa é nula). Isso é adequado, sabendo que emissão pode não ser expedição? Sim / Não / Ajustar texto
  3. Na notificação eletrônica, a Res. 931/2022, art. 5º, considera expedida na disponibilização no SNE. Precisamos
     tratar esse caso de forma diferente? Sim / Não

### A2. Recurso contra a decisão da JARI — `transito.recurso_penalidade.segunda_instancia`

- **Texto proposto:** "Se a JARI decidir o recurso, ainda cabe um novo recurso, em segunda instância. O prazo é de 30
  dias, contados da publicação ou da notificação da decisão da JARI."
- **Fontes:** CTB, art. 288, caput; Res. 918/2022, art. 16.
- **Citação:** CTB, art. 288: "Das decisões da JARI cabe recurso a ser interposto, na forma do artigo seguinte, no prazo
  de trinta dias" [...] "contado da publicação ou da notificação da decisão".
- **Perguntas:**
  1. A frase completa do art. 288 confirma o texto proposto? Sim / Não
  2. O texto deve mencionar quem julga a segunda instância (CETRAN, CONTRANDIFE, colegiado)? Sim / Não

### A3. Prazo da defesa da autuação na regulamentação — `transito.processo.prazos_contran`

- **Texto proposto:** "A notificação de autuação deve trazer a data final para a defesa da autuação. Esse prazo não
  pode ser menor que 30 dias, contados da data em que a notificação foi expedida ou publicada em edital."
- **Fonte:** Res. 918/2022, art. 4º, § 2º (citação integral no arquivo).
- **Perguntas:**
  1. Texto correto e vigente? Sim / Não
  2. Há prazo diferente para órgãos que usam só a notificação eletrônica? Sim / Não

### A4. Prazo que termina em feriado ou fim de semana — `transito.prazos.prorrogacao_dia_util`

- **Texto proposto:** "Se o último dia do prazo cair em feriado, sábado, domingo ou dia sem expediente (ou com
  expediente encerrado mais cedo), o prazo passa para o primeiro dia útil seguinte."
- **Fonte:** Res. 918/2022, art. 29, parágrafo único: "Considera-se prorrogado o prazo até o 1º (primeiro) dia útil se o
  vencimento cair em feriado, sábado, domingo, em dia que não houver expediente ou este for encerrado antes da hora normal."
- **Observações:** o CTB não usa "dias úteis" nem trata dessa prorrogação. A Lei 9.784/1999, art. 66, § 1º, tem regra
  parecida, mas só se aplica subsidiariamente (art. 69).
- **Perguntas:**
  1. Podemos dizer isso a usuários de qualquer estado/município? Sim / Não
  2. O app só conhece feriados **nacionais**. Basta avisar que feriados locais e dias sem expediente do órgão podem
     adiar o prazo, sem calcular? Sim / Não
  3. A data impressa na notificação já considera essa prorrogação? Sim / Não / Depende do órgão

### A5. Contagem dos prazos em dias corridos — `transito.prazos.contagem_dias`

- **Texto proposto:** "Os prazos para indicar o condutor, apresentar a defesa da autuação e recorrer são contados em
  dias seguidos (corridos). Não se conta o dia da notificação ou da publicação em edital; conta-se o último dia."
- **Fonte:** Res. 918/2022, art. 29, caput (citação integral no arquivo).
- **Perguntas:**
  1. Texto correto e vigente? Sim / Não
  2. Hoje o app mostra a contagem em dias corridos **e** em dias úteis, como referência. Podemos deixar de mostrar dias
     úteis? Sim / Não
  3. "Dia da notificação": é o dia do recebimento, o da expedição ou o da disponibilização no SNE (Res. 918, art. 4º,
     § 6º: "considerado notificado 30 dias após a inclusão")? Explique.

### A6. Desconto de 40% pelo SNE — `transito.pagamento.desconto_sne`

- **Texto proposto:** "Quem recebe a notificação pelo sistema de notificação eletrônica (SNE) pode pagar a multa com
  40% de desconto (60% do valor) se, pelo sistema, reconhecer a infração e abrir mão da defesa e do recurso, e pagar
  antes do vencimento."
- **Fontes:** CTB, art. 284, § 1º (redação da Lei 14.599/2023); Res. 931/2022, art. 9º, § 1º, I.
- **Atenção:** as condições do § 1º foram lidas só em paráfrase.
- **Perguntas:**
  1. As condições do texto proposto estão completas (inclusive a adesão ao SNE **antes** do envio da notificação)? Sim / Não
  2. O desconto vale mesmo se o órgão autuador não aderiu ao SNE (CTB, art. 284, § 6º, lido em paráfrase)? Sim / Não
  3. Podemos mencionar esse desconto a quem recebeu a notificação em papel? Sim / Não

### A7. Desconto de 20% até o vencimento — `transito.pagamento.desconto_na_autuacao`

- **Texto proposto:** "A multa pode ser paga com 20% de desconto até o vencimento informado na notificação, sem perder o
  direito de apresentar defesa ou recurso."
- **Fontes:** Res. 931/2022, art. 9º, § 1º, II; CTB, art. 284, caput.
- **Perguntas:**
  1. O desconto de 20% vale já na **notificação de autuação** ou só na **notificação de penalidade**?
  2. Se só na penalidade, podemos dizer na autuação: "o desconto de 20% aparece depois, na notificação da penalidade"? Sim / Não

### A8. Tabela oficial de códigos de infração — `transito.infracoes.tabela_codigos`

- **Situação:** fonte identificada (MBFT, Res. CONTRAN 985/2022, com alterações até a Res. 1031/2026), mas os anexos
  (arquivos ZIP) **não foram lidos**. Sem texto proposto.
- **Perguntas:**
  1. A tabela de enquadramento vigente está nos anexos do MBFT (Res. 985/2022)? Sim / Não / Outra fonte: ____
  2. Ela traz, por código, gravidade e multiplicador da multa? Sim / Não

### A9. Multas com valor multiplicado — `transito.multa.multiplicadores`

- **Texto proposto:** "Algumas infrações têm a multa agravada. Nesses casos, o próprio Código de Trânsito diz o fator:
  por exemplo, multa 'três vezes', 'cinco vezes' ou 'dez vezes' o valor da gravidade."
- **Fonte:** CTB, art. 258, § 2º; exemplos arts. 165, 193, 202 (citações no arquivo).
- **Perguntas:**
  1. Texto correto? Sim / Não
  2. Os valores do art. 258 (R$ 293,47 / 195,23 / 130,16 / 88,38) continuam os vigentes, ou houve correção pelo CONTRAN
     (art. 319-A)? Vigentes / Corrigidos em ____

---

## Parte B — 20 itens já usados pelo app (`verificado_fonte`), sem revisão profissional

O texto destes itens já aparece ao usuário, com o aviso "conteúdo ainda não revisado por profissional". Pedimos
aprovar, corrigir ou reprovar cada um (o texto e a citação estão no arquivo YAML):

| Id | Assunto | Pergunta específica |
|---|---|---|
| `transito.auto_infracao.o_que_e` | o que é o auto de infração | — |
| `transito.penalidade.quando_aplicada` | quando a multa é aplicada | — |
| `transito.defesa_autuacao.prazo_minimo` | prazo mínimo da defesa (30 dias da expedição) | O app usa este número para alertar quando a data impressa dá menos de 30 dias da **emissão**: adequado? |
| `transito.indicacao_condutor.prazo` | indicação do condutor | — |
| `transito.multa.valores_por_gravidade` | valores por gravidade | Valores vigentes? (ver A9) |
| `transito.multa.pontos_por_gravidade` | pontos na CNH | — |
| `transito.recurso_penalidade.prazo_minimo` | prazo mínimo do recurso | — |
| `transito.recurso_penalidade.vencimento_igual_prazo` | vencimento = prazo do recurso | — |
| `transito.pagamento.valor_80_por_cento` | pagar 80% até o vencimento | O app calcula e mostra o valor com 80%: adequado? |
| `transito.pagamento.nao_impede_contestar` | pagar não impede contestar | — |
| `transito.recurso_penalidade.efeito_suspensivo` | efeito suspensivo do recurso | — |
| `transito.recurso_penalidade.sem_pagar` | recorrer sem pagar | — |
| `geral.feriados.*` (4 itens) | feriados nacionais e Sexta-feira da Paixão como "provável" | Tratar a Sexta-feira da Paixão como "provável feriado" é adequado? |
| `geral.orientacao.*` (4 itens) | orientações do app (procurar o órgão, profissional, golpe, sem informação) | Os textos são neutros e não recomendam nenhuma ação? |

## Parte C — Perguntas gerais

1. O app nunca diz "você deve pagar/recorrer". As **opções** (defesa, indicação do condutor, recurso, pagamento com
   desconto) estão descritas de forma neutra o suficiente? Sim / Não
2. Há alguma informação que o app **não deveria** dar a um leigo sem orientação profissional? Quais?
3. Com que frequência a base deve ser revisada (hoje: aviso automático após 180 dias da verificação)?

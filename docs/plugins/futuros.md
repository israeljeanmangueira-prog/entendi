# Plugins das próximas fases (stubs documentados)

Fonte única: [`lib/plugins/stubs.ts`](../../lib/plugins/stubs.ts). Nenhum destes está implementado nem registrado.
Antes de implementar, confirme o leiaute **vigente** na documentação oficial e valide contra exemplos públicos.
Nada abaixo foi conferido em fonte oficial nesta sessão.

| Plugin | Nível | Fase | Depende de base revisada |
|---|---|---|---|
| `nfe_danfe` — NF-e (DANFE ou XML) | VERDE | 2 | não |
| `nfse` — NFS-e | VERDE | 2 | não |
| `das` — DAS (Simples Nacional) | AMARELO | 2 | sim |
| `darf` — DARF | AMARELO | 2 | sim |
| `gps` — GPS (Previdência Social) | AMARELO | 3 | sim |
| `fgts` — Guia do FGTS (GFD/GRF) | AMARELO | 3 | sim |
| `orgao_publico_oficio` — Ofício ou notificação de órgão público | CINZA | 2 | sim |
| `demonstracao_contabil_descritiva` — Demonstração contábil (balanço, DRE) | VERMELHO | 3 | sim |

## `nfe_danfe` — NF-e (DANFE ou XML) (VERDE, fase 2)

**Campos:** chave de acesso (44 dígitos); UF, ano/mês, CNPJ do emitente, modelo, série e número (da chave); emitente e destinatário; itens e valores; valor total; data de emissão.

**Validações verificáveis (como fato):**
- DV da chave (módulo 11)
- UF e CNPJ da chave x emitente impresso
- soma dos itens x total da nota
- modelo 55 na chave
- XML: parser seguro (sem DTD/entidades externas; contra XXE e billion laughs)

**Não fazer:**
- não consultar a situação na SEFAZ (não disponível aqui): dizer isso na tela
- não opinar sobre tributos da nota

**Fontes a consultar antes:** Manual de Orientação do Contribuinte (MOC) da NF-e, versão vigente — Portal Nacional da NF-e.

## `nfse` — NFS-e (VERDE, fase 2)

**Campos:** número, data, prestador, tomador, serviço, valor.

**Validações verificáveis (como fato):**
- padrão nacional: estrutura e chave conforme o leiaute nacional
- layouts municipais: só o que for verificável (soma, datas)

**Não fazer:**
- leiautes municipais variam: sem leiaute conhecido, tratar como CINZA

**Fontes a consultar antes:** Documentação técnica da NFS-e padrão nacional (gov.br/nfse).

## `das` — DAS (Simples Nacional) (AMARELO, fase 2)

**Campos:** período de apuração; CNPJ; número do documento; valor; vencimento; código de barras de arrecadação.

**Validações verificáveis (como fato):**
- código de arrecadação (já implementado em guia_arrecadacao)
- valor do código x impresso
- vencida (fato)

**Não fazer:**
- não calcular juros, multa ou valor devido
- não interpretar o regime tributário

**Fontes a consultar antes:** Portal do Simples Nacional (Receita Federal).

**Base curada necessária (revisão humana):** o que é o DAS e onde emitir guia atualizada.

## `darf` — DARF (AMARELO, fase 2)

**Campos:** período de apuração; CPF/CNPJ; código da receita; número de referência; vencimento; valor principal, multa, juros e total.

**Validações verificáveis (como fato):**
- principal + multa + juros = total (aritmética)
- código de arrecadação
- vencida (fato)

**Não fazer:**
- não dizer a que tributo corresponde o código da receita sem a tabela oficial na base
- não calcular encargos

**Fontes a consultar antes:** Tabela de códigos de receita (Receita Federal); Manual do DARF.

**Base curada necessária (revisão humana):** tabela de códigos de receita revisada.

## `gps` — GPS (Previdência Social) (AMARELO, fase 3)

**Campos:** código de pagamento; competência; identificador; valores do INSS, outras entidades, atualização monetária e total.

**Validações verificáveis (como fato):**
- soma das parcelas = total
- código de arrecadação

**Não fazer:**
- não calcular contribuição
- GPS foi substituída por DARF/eSocial para parte dos contribuintes: confirmar vigência antes

**Fontes a consultar antes:** Receita Federal / INSS — tabela de códigos de pagamento da GPS.

**Base curada necessária (revisão humana):** códigos de pagamento e vigência.

## `fgts` — Guia do FGTS (GFD/GRF) (AMARELO, fase 3)

**Campos:** empregador; competência; valor; vencimento; identificador da guia.

**Validações verificáveis (como fato):**
- código de arrecadação ou Pix
- vencida (fato)

**Não fazer:**
- não calcular FGTS nem multa rescisória

**Fontes a consultar antes:** Manual do FGTS Digital (gov.br).

**Base curada necessária (revisão humana):** o que é a guia e onde emitir.

## `orgao_publico_oficio` — Ofício ou notificação de órgão público (CINZA, fase 2)

**Campos:** órgão emissor; número do processo; data; assunto; prazo escrito no documento.

**Validações verificáveis (como fato):**
- datas e prazos ESCRITOS no documento (nunca calculados)
- número de processo no formato do órgão, quando houver regra pública

**Não fazer:**
- não calcular prazo processual
- não interpretar obrigação legal
- sempre orientar a procurar o órgão ou um advogado

**Base curada necessária (revisão humana):** orientações por tipo de órgão, revisadas por advogado.

## `demonstracao_contabil_descritiva` — Demonstração contábil (balanço, DRE) (VERMELHO, fase 3)

**Campos:** contas e valores; período; entidade.

**Validações verificáveis (como fato):**
- somas e subtotais (aritmética), apresentadas como fato
- ativo = passivo + patrimônio líquido

**Não fazer:**
- não concluir se está certo ou errado
- não sugerir tratamento contábil ou fiscal
- sempre orientar a procurar um contador

**Fontes a consultar antes:** NBC/CPC aplicáveis — só para nomenclatura, nunca para conclusão.

**Base curada necessária (revisão humana):** glossário de contas revisado por contador.

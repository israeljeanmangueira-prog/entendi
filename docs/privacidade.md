# Privacidade no Entendi (linguagem simples)

> **Rascunho técnico para o jurídico da empresa.** Descreve o que o sistema faz hoje. Não é a política oficial: o texto final,
> a base legal (LGPD), o encarregado (DPO) e os contatos precisam ser definidos pelo jurídico antes do uso público.

## O que acontece com o seu documento

1. **Você envia** uma foto, um PDF ou a linha digitável. Não pedimos login.
2. **Lemos no nosso servidor**: o texto da foto e o código de barras são lidos por programas que rodam no próprio servidor.
   Nessa etapa, nada sai dele.
3. **Escondemos seus dados pessoais** antes de qualquer outro passo: CPF, CNPJ, CNH, RENAVAM, placa, nomes, endereços,
   telefones, e-mails e contas bancárias viram marcadores como `[CPF_1]`. Se não conseguirmos esconder com segurança,
   **não enviamos nada** para fora e usamos um modo mais simples, só com regras.
4. **Para alguns documentos**, enviamos o **texto já sem os dados pessoais** a um serviço de inteligência artificial
   (hoje, o Gemini do Google), para ajudar a ler ou a explicar. **Nunca enviamos a foto.** Boletos e guias **não** usam esse serviço.
5. **Você confere** os dados na tela e recebe a explicação, com a fonte de cada frase.
6. **Descartamos tudo**: o documento não é gravado em disco nem em banco de dados. Os registros técnicos (logs) guardam só
   números como "tempo de leitura" e "quantos dados foram escondidos" — **nunca** o conteúdo.

## O que fica com o serviço de inteligência artificial

Depende do plano contratado com o provedor. No **plano gratuito** do Gemini, o Google pode usar o conteúdo para melhorar seus
produtos e revisores humanos podem lê-lo; por isso, nesse plano, o Entendi só deve ser usado com **documentos fictícios**.
O uso público exige plano pago e aprovação do jurídico (o sistema não inicia em produção sem isso).

## No seu aparelho

Nada é salvo no navegador. A página não usa cookies de rastreamento nem ferramentas de análise de terceiros.

## Limites que você deve conhecer

- O sistema de esconder dados é automático e pode falhar com nomes ou endereços escritos sem rótulo.
- Não envie documentos de outras pessoas sem autorização.

## Pontos a definir pelo jurídico

Base legal do tratamento; transferência internacional (o provedor processa fora do Brasil); retenção pelo provedor; contrato
(DPA) com o provedor; canal do titular e encarregado; idade mínima (os termos do Gemini exigem 18 anos); uso por consumidor final.

/**
 * Atualização ÚNICA da base com a pesquisa de fontes oficiais de 2026-11-26 (Etapa C2).
 * Uso: node scripts/pesquisa-2026-11-26.mjs
 * Preenche texto proposto, fonte, citação literal (trechos lidos) e notas das 9 pendências.
 * TODAS continuam status a_verificar e revisao_humana pendente: promover é decisão humana
 * (ver docs/pacote_revisao.md).
 */
import fs from "node:fs";
import YAML from "yaml";

const CTB = "https://www.planalto.gov.br/ccivil_03/leis/l9503compilado.htm";
const R918 = "https://www.gov.br/transportes/pt-br/assuntos/transito/conteudo-Senatran/resolucoes2/Resoluo918.compilada.pdf/@@display-file/file";
const R931 = "https://www.in.gov.br/web/dou/-/resolucao-contran-n-931-de-28-de-marco-de-2022-390300632";
const R985 = "https://www.gov.br/transportes/pt-br/assuntos/transito/conteudo-contran/resolucoes/Resolucao9852022.pdf/@@display-file/file";
const HOJE = "2026-11-26";
const RESSALVA_918 =
  "Fonte: versão COMPILADA da Res. 918/2022 no gov.br (não o DOU); a lista do gov.br indica alteração pela Res. 991/2023, não conferida. ";

const ATUALIZACOES = {
  "transito.autuacao.prazo_expedicao": {
    titulo: "Prazo para o órgão expedir a notificação de autuação",
    texto:
      "O órgão de trânsito tem até 30 dias, contados da data da infração, para expedir (enviar) a notificação de autuação. Se não expedir nesse prazo, o auto de infração é arquivado.",
    fonte: {
      titulo: "Resolução CONTRAN nº 918/2022 (compilada, gov.br) e CTB (Planalto)",
      url: R918,
      trecho_referencia: "Res. CONTRAN 918/2022, art. 4º, caput e § 1º; CTB, art. 281, § 1º, II",
      citacao:
        'Res. 918, art. 4º: "o órgão autuador expedirá, no prazo máximo de 30 (trinta) dias contados da data do cometimento da infração, a NA dirigida ao proprietário do veículo" [...] "§ 1º A não expedição da NA no prazo previsto no caput ensejará o arquivamento do AIT." CTB, art. 281, § 1º, II: "se, no prazo máximo de trinta dias, não for expedida a notificação da autuação."',
    },
    notas:
      RESSALVA_918 +
      "A Res. 931/2022, art. 5º, considera expedida a notificação pelo SNE na sua efetiva disponibilização no sistema. Dúvida que continua: a data de EMISSÃO impressa na notificação nem sempre é a data de EXPEDIÇÃO.",
  },
  "transito.recurso_penalidade.segunda_instancia": {
    titulo: "Recurso contra a decisão da JARI (segunda instância)",
    texto:
      "Se a JARI decidir o recurso, ainda cabe um novo recurso, em segunda instância. O prazo é de 30 dias, contados da publicação ou da notificação da decisão da JARI.",
    fonte: {
      titulo: "CTB (Planalto) e Resolução CONTRAN nº 918/2022 (compilada, gov.br)",
      url: CTB,
      trecho_referencia: "CTB, art. 288, caput; Res. CONTRAN 918/2022, art. 16",
      citacao:
        'CTB, art. 288: "Das decisões da JARI cabe recurso a ser interposto, na forma do artigo seguinte, no prazo de trinta dias" [...] "contado da publicação ou da notificação da decisão". Res. 918, art. 16: "Das decisões da JARI caberá recurso em segunda instância na forma dos arts. 288 e 289 do CTB."',
    },
    notas: "Citação do CTB lida em dois trechos (limite da ferramenta de leitura); conferir a frase inteira no Planalto.",
  },
  "transito.processo.prazos_contran": {
    titulo: "Prazo da defesa da autuação na regulamentação do CONTRAN",
    texto:
      "A notificação de autuação deve trazer a data final para a defesa da autuação. Esse prazo não pode ser menor que 30 dias, contados da data em que a notificação foi expedida ou publicada em edital.",
    fonte: {
      titulo: "Resolução CONTRAN nº 918/2022 (compilada, gov.br)",
      url: R918,
      trecho_referencia: "Res. CONTRAN 918/2022, art. 4º, § 2º",
      citacao:
        '"§ 2º Na NA constará a data do término do prazo para a apresentação da defesa da autuação pelo proprietário do veículo, principal condutor ou pelo condutor infrator devidamente identificado, que não será inferior a 30 (trinta) dias, contados da data de expedição da NA ou publicação por edital, observado o disposto no art. 14."',
    },
    notas: RESSALVA_918 + "Coincide com o CTB, art. 281-A (entrada transito.defesa_autuacao.prazo_minimo).",
  },
  "transito.prazos.prorrogacao_dia_util": {
    titulo: "Prazo que termina em feriado ou fim de semana",
    texto:
      "Se o último dia do prazo cair em feriado, sábado, domingo ou dia sem expediente (ou com expediente encerrado mais cedo), o prazo passa para o primeiro dia útil seguinte.",
    fonte: {
      titulo: "Resolução CONTRAN nº 918/2022 (compilada, gov.br)",
      url: R918,
      trecho_referencia: "Res. CONTRAN 918/2022, art. 29, parágrafo único",
      citacao:
        '"Parágrafo único. Considera-se prorrogado o prazo até o 1º (primeiro) dia útil se o vencimento cair em feriado, sábado, domingo, em dia que não houver expediente ou este for encerrado antes da hora normal."',
    },
    notas:
      RESSALVA_918 +
      "O CTB não usa a expressão \"dias úteis\" nem trata de prorrogação desses prazos (busca no texto compilado do Planalto em 2026-11-26). A Lei 9.784/1999, art. 66, § 1º, tem regra parecida, mas só se aplica subsidiariamente (art. 69) e é lei federal. Dúvida para o profissional: feriados estaduais/municipais e \"dia sem expediente\" do órgão autuador, que o app não tem como saber.",
  },
  "transito.prazos.contagem_dias": {
    titulo: "Como se contam os prazos (dias corridos)",
    texto:
      "Os prazos para indicar o condutor, apresentar a defesa da autuação e recorrer são contados em dias seguidos (corridos). Não se conta o dia da notificação ou da publicação em edital; conta-se o último dia.",
    fonte: {
      titulo: "Resolução CONTRAN nº 918/2022 (compilada, gov.br)",
      url: R918,
      trecho_referencia: "Res. CONTRAN 918/2022, art. 29, caput",
      citacao:
        '"Art. 29. A contagem dos prazos para apresentação de condutor e interposição da defesa da autuação e dos recursos de que trata esta Resolução será em dias consecutivos, excluindo-se o dia da notificação ou publicação por meio de edital, e incluindo-se o dia do vencimento."',
    },
    notas:
      RESSALVA_918 +
      "Se promovida, o app pode deixar de mostrar a contagem em dias úteis como alternativa. A Res. 918, art. 4º, § 6º, diz que, na notificação eletrônica, a pessoa é considerada notificada 30 dias após a inclusão no sistema: ponto a confirmar.",
  },
  "transito.pagamento.desconto_sne": {
    titulo: "Desconto de 40% pelo sistema de notificação eletrônica (SNE)",
    texto:
      "Quem recebe a notificação pelo sistema de notificação eletrônica (SNE) pode pagar a multa com 40% de desconto (60% do valor) se, pelo sistema, reconhecer a infração e abrir mão da defesa e do recurso, e pagar antes do vencimento.",
    fonte: {
      titulo: "CTB (Planalto) e Resolução CONTRAN nº 931/2022 (DOU)",
      url: CTB,
      trecho_referencia: "CTB, art. 284, § 1º (redação da Lei 14.599/2023); Res. CONTRAN 931/2022, art. 9º, § 1º, I",
      citacao:
        'CTB, art. 284, § 1º: [...] "por 60% (sessenta por cento) do seu valor" [...]. Res. 931/2022, art. 9º, § 1º: "Os documentos de arrecadação de multas de trânsito serão gerados pelos órgãos autuadores, e disponibilizados pelo SNE, na seguinte forma: I - com desconto de quarenta por cento nas condições estabelecidas pelo § 1º do art. 284 do CTB;"',
    },
    notas:
      "As CONDIÇÕES do § 1º (declarar que não vai apresentar defesa ou recurso, adesão ao sistema antes do envio da notificação de autuação, pagamento antes do vencimento) foram lidas só em paráfrase: conferir o texto integral no Planalto. A Res. 931 consultada é a publicação original no DOU (01/04/2022); alterações posteriores não conferidas.",
  },
  "transito.pagamento.desconto_na_autuacao": {
    titulo: "Desconto de 20% até o vencimento",
    texto:
      "A multa pode ser paga com 20% de desconto até o vencimento informado na notificação, sem perder o direito de apresentar defesa ou recurso.",
    fonte: {
      titulo: "Resolução CONTRAN nº 931/2022 (DOU) e CTB (Planalto)",
      url: R931,
      trecho_referencia: "Res. CONTRAN 931/2022, art. 9º, § 1º, II; CTB, art. 284, caput",
      citacao:
        'Res. 931, art. 9º, § 1º: "II - com desconto de vinte por cento, até o vencimento, nos termos do caput do art. 284 do CTB, facultada ao infrator a possibilidade de apresentar defesa ou recurso;". CTB, art. 284: [...] "até a data do vencimento expressa na notificação, por oitenta por cento do seu valor".',
    },
    notas:
      "Dúvida que dá nome a esta entrada: o desconto de 20% vale já na NOTIFICAÇÃO DE AUTUAÇÃO ou só na NOTIFICAÇÃO DE PENALIDADE? O CTB diz \"vencimento expresso na notificação\" sem dizer qual. Na fase de autuação, o desconto que a lei menciona claramente é o de 40% pelo SNE (ver transito.pagamento.desconto_sne).",
  },
  "transito.infracoes.tabela_codigos": {
    titulo: "Tabela oficial de códigos de infração",
    fonte: {
      titulo: "Manual Brasileiro de Fiscalização de Trânsito (MBFT), Resolução CONTRAN nº 985/2022 — gov.br",
      url: R985,
      trecho_referencia: "Res. CONTRAN 985/2022 (MBFT) e alterações",
      citacao: null,
    },
    notas:
      "Fonte identificada em 2026-11-26 na lista de resoluções do gov.br: MBFT aprovado pela Res. CONTRAN 985/2022 (revogou a 925/2022), alterado pelas Res. 1003/2023, 1009/2024, 1012/2024, 1013/2024 e 1031/2026. Os anexos do MBFT são arquivos ZIP e NÃO foram lidos; as colunas (código, desdobramento, descrição, amparo legal, gravidade, multiplicador) não foram confirmadas. Próximo passo: baixar os anexos e importar a tabela como dados com teste.",
  },
  "transito.multa.multiplicadores": {
    titulo: "Multas com valor multiplicado",
    texto:
      "Algumas infrações têm a multa agravada. Nesses casos, o próprio Código de Trânsito diz o fator: por exemplo, multa \"três vezes\", \"cinco vezes\" ou \"dez vezes\" o valor da gravidade.",
    fonte: {
      titulo: "Código de Trânsito Brasileiro (Lei 9.503/1997), texto compilado — Planalto",
      url: CTB,
      trecho_referencia: "CTB, art. 258, § 2º; exemplos: arts. 165, 193 e 202",
      citacao:
        'Art. 258, § 2º: "Quando se tratar de multa agravada, o fator multiplicador ou índice adicional específico é o previsto neste Código." Art. 165: "Penalidade - multa (dez vezes) e suspensão do direito de dirigir por 12 (doze) meses." Art. 193: "Penalidade - multa (três vezes)." Art. 202: "Penalidade - multa (cinco vezes)."',
    },
    notas:
      "Para o app usar multiplicadores no cálculo, é preciso a tabela por código (ver transito.infracoes.tabela_codigos). O art. 319-A permite ao CONTRAN corrigir os valores: não foi verificado se houve correção dos valores do art. 258.",
  },
};

const arq = "knowledge/transito/multas.yaml";
const original = fs.readFileSync(arq, "utf8").replace(/\r\n/g, "\n");
const cabecalho = original.slice(0, original.indexOf("\n- id:") + 1);
const lista = YAML.parse(original);
let n = 0;
for (const e of lista) {
  const a = ATUALIZACOES[e.id];
  if (!a) continue;
  if (e.status !== "a_verificar") throw new Error(`${e.id} não está a_verificar`);
  if (a.titulo) e.titulo = a.titulo;
  if (a.texto) e.texto = a.texto;
  if (a.fonte) e.fonte = a.fonte;
  e.data_verificacao = a.fonte?.citacao ? HOJE : null;
  e.status = "a_verificar";
  e.revisao_humana = "pendente";
  e.notas = `[Pesquisa ${HOJE}] ${a.notas}${e.notas ? ` | Antes: ${e.notas}` : ""}`;
  n++;
}
if (n !== Object.keys(ATUALIZACOES).length) throw new Error(`atualizei ${n}, esperava ${Object.keys(ATUALIZACOES).length}`);
fs.writeFileSync(arq, cabecalho + YAML.stringify(lista, { lineWidth: 110 }).replace(/^- id:/gm, "\n- id:").trimStart());
console.log(`atualizadas: ${n} (todas a_verificar, revisão pendente)`);

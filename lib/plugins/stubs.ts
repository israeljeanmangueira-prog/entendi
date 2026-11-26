/**
 * Stubs documentados (seção 12.5): contrato preenchido, NÃO implementados e NÃO registrados em PLUGINS.
 * Servem de especificação para as próximas fases. Antes de implementar qualquer um, confirmar o leiaute
 * VIGENTE na documentação oficial (Receita Federal, SEFAZ, portal da NFS-e, CAIXA) e validar contra
 * exemplos públicos — nada aqui foi conferido em fonte oficial nesta sessão, salvo onde dito.
 */
import type { RiskLevel } from "./tipos";

export interface PluginFuturo {
  id: string;
  nome: string;
  risk: RiskLevel;
  /** fase sugerida (2 = próxima) */
  fase: 2 | 3;
  /** campos que dá para extrair (código, XML ou texto) */
  campos: string[];
  /** checagens verificáveis por código, apresentadas como fato */
  validacoes: string[];
  /** o que o app NÃO deve fazer neste tipo */
  limites: string[];
  /** fontes oficiais a consultar antes de implementar (não lidas nesta sessão, salvo indicação) */
  fontesAConsultar: string[];
  /** depende de conteúdo curado (base) revisado por profissional */
  dependeDeBase: string[];
}

export const PLUGINS_FUTUROS: PluginFuturo[] = [
  {
    id: "nfe_danfe",
    nome: "NF-e (DANFE ou XML)",
    risk: "verde",
    fase: 2,
    campos: ["chave de acesso (44 dígitos)", "UF, ano/mês, CNPJ do emitente, modelo, série e número (da chave)", "emitente e destinatário", "itens e valores", "valor total", "data de emissão"],
    validacoes: ["DV da chave (módulo 11)", "UF e CNPJ da chave x emitente impresso", "soma dos itens x total da nota", "modelo 55 na chave", "XML: parser seguro (sem DTD/entidades externas; contra XXE e billion laughs)"],
    limites: ["não consultar a situação na SEFAZ (não disponível aqui): dizer isso na tela", "não opinar sobre tributos da nota"],
    fontesAConsultar: ["Manual de Orientação do Contribuinte (MOC) da NF-e, versão vigente — Portal Nacional da NF-e"],
    dependeDeBase: [],
  },
  {
    id: "nfse",
    nome: "NFS-e",
    risk: "verde",
    fase: 2,
    campos: ["número, data, prestador, tomador, serviço, valor"],
    validacoes: ["padrão nacional: estrutura e chave conforme o leiaute nacional", "layouts municipais: só o que for verificável (soma, datas)"],
    limites: ["leiautes municipais variam: sem leiaute conhecido, tratar como CINZA"],
    fontesAConsultar: ["Documentação técnica da NFS-e padrão nacional (gov.br/nfse)"],
    dependeDeBase: [],
  },
  {
    id: "das",
    nome: "DAS (Simples Nacional)",
    risk: "amarelo",
    fase: 2,
    campos: ["período de apuração", "CNPJ", "número do documento", "valor", "vencimento", "código de barras de arrecadação"],
    validacoes: ["código de arrecadação (já implementado em guia_arrecadacao)", "valor do código x impresso", "vencida (fato)"],
    limites: ["não calcular juros, multa ou valor devido", "não interpretar o regime tributário"],
    fontesAConsultar: ["Portal do Simples Nacional (Receita Federal)"],
    dependeDeBase: ["o que é o DAS e onde emitir guia atualizada"],
  },
  {
    id: "darf",
    nome: "DARF",
    risk: "amarelo",
    fase: 2,
    campos: ["período de apuração", "CPF/CNPJ", "código da receita", "número de referência", "vencimento", "valor principal, multa, juros e total"],
    validacoes: ["principal + multa + juros = total (aritmética)", "código de arrecadação", "vencida (fato)"],
    limites: ["não dizer a que tributo corresponde o código da receita sem a tabela oficial na base", "não calcular encargos"],
    fontesAConsultar: ["Tabela de códigos de receita (Receita Federal)", "Manual do DARF"],
    dependeDeBase: ["tabela de códigos de receita revisada"],
  },
  {
    id: "gps",
    nome: "GPS (Previdência Social)",
    risk: "amarelo",
    fase: 3,
    campos: ["código de pagamento", "competência", "identificador", "valores do INSS, outras entidades, atualização monetária e total"],
    validacoes: ["soma das parcelas = total", "código de arrecadação"],
    limites: ["não calcular contribuição", "GPS foi substituída por DARF/eSocial para parte dos contribuintes: confirmar vigência antes"],
    fontesAConsultar: ["Receita Federal / INSS — tabela de códigos de pagamento da GPS"],
    dependeDeBase: ["códigos de pagamento e vigência"],
  },
  {
    id: "fgts",
    nome: "Guia do FGTS (GFD/GRF)",
    risk: "amarelo",
    fase: 3,
    campos: ["empregador", "competência", "valor", "vencimento", "identificador da guia"],
    validacoes: ["código de arrecadação ou Pix", "vencida (fato)"],
    limites: ["não calcular FGTS nem multa rescisória"],
    fontesAConsultar: ["Manual do FGTS Digital (gov.br)"],
    dependeDeBase: ["o que é a guia e onde emitir"],
  },
  {
    id: "orgao_publico_oficio",
    nome: "Ofício ou notificação de órgão público",
    risk: "cinza",
    fase: 2,
    campos: ["órgão emissor", "número do processo", "data", "assunto", "prazo escrito no documento"],
    validacoes: ["datas e prazos ESCRITOS no documento (nunca calculados)", "número de processo no formato do órgão, quando houver regra pública"],
    limites: ["não calcular prazo processual", "não interpretar obrigação legal", "sempre orientar a procurar o órgão ou um advogado"],
    fontesAConsultar: [],
    dependeDeBase: ["orientações por tipo de órgão, revisadas por advogado"],
  },
  {
    id: "demonstracao_contabil_descritiva",
    nome: "Demonstração contábil (balanço, DRE)",
    risk: "vermelho",
    fase: 3,
    campos: ["contas e valores", "período", "entidade"],
    validacoes: ["somas e subtotais (aritmética), apresentadas como fato", "ativo = passivo + patrimônio líquido"],
    limites: ["não concluir se está certo ou errado", "não sugerir tratamento contábil ou fiscal", "sempre orientar a procurar um contador"],
    fontesAConsultar: ["NBC/CPC aplicáveis — só para nomenclatura, nunca para conclusão"],
    dependeDeBase: ["glossário de contas revisado por contador"],
  },
];

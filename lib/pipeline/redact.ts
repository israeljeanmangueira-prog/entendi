import type { MaskedText } from "@/lib/providers/tipos";
import { cnhValida, cnpjValido, cpfValido, renavamValido } from "./validadores";

/**
 * Mascaramento de PII ANTES de qualquer envio a API externa.
 *
 * Estratégia (em camadas, da mais específica para a mais ampla):
 *  1. Linhas com rótulo de dado pessoal (Nome, Proprietário, Endereço, CPF...): mascara o VALOR do rótulo.
 *     Se o rótulo está sozinho na linha (layout "rótulo em cima, valor embaixo"), mascara a próxima linha.
 *  2. Padrões: CPF/CNPJ formatados, e-mail, telefone, CEP, placa.
 *  3. Qualquer sequência de 9 a 14 dígitos (CPF/CNH/RENAVAM/CNPJ sem formatação, mesmo com DV inválido
 *     por erro de OCR). Os validadores de DV são usados para ROTULAR o tipo, não para decidir se mascara.
 *
 * Limitação conhecida: nomes e endereços SEM rótulo não são detectados.
 */

export type TipoPII =
  | "CPF"
  | "CNPJ"
  | "CNH"
  | "RENAVAM"
  | "NUMERO"
  | "PLACA"
  | "CEP"
  | "EMAIL"
  | "TELEFONE"
  | "NOME"
  | "ENDERECO"
  | "DADO_PESSOAL"
  | "CHAVE_PIX"
  | "CONTA_BANCARIA"
  | "PROCESSO";

interface BaseRedacao {
  contagem: Partial<Record<TipoPII, number>>;
  /**
   * token → valor original ("[CPF_1]" → "529.982.247-25"). SÓ em memória no servidor, durante a
   * requisição. Nunca vai ao LLM nem a logs. Serve para mostrar ao usuário os valores reais.
   */
  mapa: Map<string, string>;
}

/**
 * Resultado da redação, FECHADO EM CASO DE FALHA (fail-closed):
 * - seguro: true  → texto é MaskedText e pode ir a um provedor de LLM (único lugar que produz MaskedText);
 * - seguro: false → a redação falhou, o texto era grande demais para verificar, ou a segunda varredura
 *   achou um padrão de dado pessoal que sobrou. texto é string comum (o compilador impede o envio) e
 *   o pipeline usa só regras locais.
 */
export type ResultadoRedacao =
  | (BaseRedacao & { seguro: true; texto: MaskedText })
  | (BaseRedacao & { seguro: false; motivo: "erro" | "grande_demais" | "residuo"; residuos: TipoPII[]; texto: string });

/** Texto maior que isso não é verificado: vai direto para as regras locais. */
export const MAX_CHARS_VERIFICAVEIS = 50_000;

const ROTULOS: { re: RegExp; tipo: TipoPII }[] = [
  {
    re: /^([^A-Za-zÀ-ú]{0,8}(?:nome(?:\s+do\s+(?:propriet[aá]rio|condutor|infrator|destinat[aá]rio))?|propriet[aá]rio(?:\s*\/\s*arrendat[aá]rio)?|arrendat[aá]rio|condutor(?:\s+infrator)?|infrator|destinat[aá]rio|respons[aá]vel|interessado|contribu[ií]nte|notificad[oa]|titular|sacado|pagador|cliente|paciente|segurad[oa]|locat[aá]ri[oa]|alun[oa]|associad[oa]|ao\(?\s*a?\)?\s*sr\.?\(?a?\)?)(?:\s*[:\-–]|\s+(?!d[aoe]s?\s)(?=\S)|\s*$))(.*)$/i,
    tipo: "NOME",
  },
  {
    re: /^([^A-Za-zÀ-ú]{0,8}(?:endere[cç]o(?:\s+(?:do\s+)?(?:propriet[aá]rio|destinat[aá]rio|para\s+correspond[eê]ncia))?|logradouro|bairro|complemento|resid[eê]ncia|domic[ií]lio)(?:\s*[:\-–]|\s+(?!d[aoe]s?\s)(?=\S)|\s*$))(.*)$/i,
    tipo: "ENDERECO",
  },
  {
    re: /^([^A-Za-zÀ-ú]{0,8}(?:cpf(?:\s*\/\s*cnpj)?|cnpj|cnh|n[ºo°.]?\s*(?:da\s+)?cnh|registro\s+(?:da\s+)?cnh|habilita[cç][aã]o|renavam|placa|chassi|rg|identidade|e-?mail|telefone|celular|cep)(?:\s*[:\-–]|\s+(?!d[aoe]s?\s)(?=\S)|\s*$))(.*)$/i,
    tipo: "DADO_PESSOAL",
  },
];

/** Token estável na requisição: o mesmo dado vira sempre o mesmo token ([CPF_1], [NOME_2]...). */
const RE_TOKEN = /\[[A-Z_]+_\d+\]/g;

export function redigir(texto: string): ResultadoRedacao {
  const contagem: Partial<Record<TipoPII, number>> = {};
  const mapa = new Map<string, string>();
  try {
    if (texto.length > MAX_CHARS_VERIFICAVEIS) {
      return { seguro: false, motivo: "grande_demais", residuos: [], texto: "", contagem, mapa };
    }
    const t = redigirInterno(texto, contagem, mapa);
    const residuos = varreduraResidual(t);
    if (residuos.length) return { seguro: false, motivo: "residuo", residuos, texto: t, contagem, mapa };
    return { seguro: true, texto: t as MaskedText, contagem, mapa };
  } catch {
    // qualquer erro num detector: nada sai do servidor
    return { seguro: false, motivo: "erro", residuos: [], texto: "", contagem, mapa };
  }
}

/** Troca os tokens pelos valores originais (para mostrar ao próprio usuário). Nunca use antes de enviar ao LLM. */
export function desmascarar(texto: string, mapa: Map<string, string>): string {
  return texto.replace(RE_TOKEN, (tok) => mapa.get(tok) ?? tok);
}

/**
 * SEGUNDA VARREDURA sobre o texto já mascarado: procura padrões de dado pessoal ESTRUTURADO que
 * sobraram (CPF, CNPJ, e-mail, telefone, placa, sequências longas de dígitos, inclusive com O/0 e
 * l/1 trocados pelo OCR). Qualquer achado bloqueia o envio ao provedor.
 */
export function varreduraResidual(mascarado: string): TipoPII[] {
  const t = mascarado.replace(RE_TOKEN, " ");
  const achados = new Set<TipoPII>();
  if (/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(t)) achados.add("EMAIL");
  for (const m of t.matchAll(/\b[\dOoIl]{3}[.,\s]?[\dOoIl]{3}[.,\s]?[\dOoIl]{3}-?[\dOoIl]{2}\b/g)) {
    if ((m[0].match(/\d/g) ?? []).length >= 8) achados.add("CPF");
  }
  if (/\b\d{2}\.?\d{3}\.?\d{3}\/\d{4}-?\d{2}\b/.test(t)) achados.add("CNPJ");
  if (/(?:\(\d{2}\)\s?|\b\d{2}\s)9?\d{4}-?\d{4}\b/.test(t)) achados.add("TELEFONE");
  if (/\b[A-Z]{3}-?\d[A-Z0-9]\d{2}\b/i.test(t)) achados.add("PLACA");
  for (const m of t.matchAll(/\d[\d.\-/ ]{7,20}\d/g)) {
    const s = m[0];
    const d = s.replace(/\D/g, "").length;
    if (d < 9) continue;
    if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(s.trim())) continue; // data
    if (/\s/.test(s) && d < 11) continue; // números soltos separados por espaço
    achados.add("NUMERO");
  }
  return [...achados];
}

function redigirInterno(texto: string, contagem: Partial<Record<TipoPII, number>>, mapa: Map<string, string>): string {
  const inc = (t: TipoPII) => (contagem[t] = (contagem[t] ?? 0) + 1);
  const porValor = new Map<string, string>();
  const seq: Partial<Record<TipoPII, number>> = {};
  /** Token estável para (tipo, valor normalizado). */
  const tag = (tipo: TipoPII, original: string) => {
    const norm = `${tipo}|${original.toUpperCase().replace(/[^A-Z0-9À-Ú]/g, "")}`;
    let tok = porValor.get(norm);
    if (!tok) {
      seq[tipo] = (seq[tipo] ?? 0) + 1;
      tok = `[${tipo}_${seq[tipo]}]`;
      porValor.set(norm, tok);
      mapa.set(tok, original.trim());
    }
    return tok;
  };

  // 0) CPF/CNPJ quebrado em duas linhas pelo OCR ("529.982.\n247-25"): mascara as duas partes,
  //    mantendo a quebra de linha (as linhas precisam continuar alinhadas com as confianças do OCR).
  texto = texto.replace(/(\d[\d.\-/ ]*\d[.\-/]?)[ \t]*\r?\n[ \t]*(\d[\d.\-/]*\d)\b/g, (m, a: string, b: string) => {
    const digitos = (a + b).replace(/\D/g, "").length;
    if (digitos !== 11 && digitos !== 14) return m;
    // não junta datas nem valores em linhas separadas
    if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(a.trim()) || /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(b.trim())) return m;
    const tipo: TipoPII = digitos === 11 ? "CPF" : "CNPJ";
    inc(tipo);
    const tok = tag(tipo, a + b);
    return `${tok}\n${tok}`;
  });

  // 1) rótulos, linha a linha
  const linhas = texto.split(/\r?\n/);
  for (let i = 0; i < linhas.length; i++) {
    for (const { re, tipo } of ROTULOS) {
      const m = re.exec(linhas[i]);
      if (!m) continue;
      const valor = m[2].trim();
      if (valor.length > 0) {
        linhas[i] = `${m[1]} ${tag(tipo, valor)}`;
        inc(tipo);
      } else {
        // valor na linha de baixo
        let j = i + 1;
        while (j < linhas.length && linhas[j].trim() === "") j++;
        if (j < linhas.length && !ROTULOS.some((r) => r.re.test(linhas[j]))) {
          linhas[j] = tag(tipo, linhas[j]);
          inc(tipo);
        }
      }
      break;
    }
  }
  let t = linhas.join("\n");

  // 1b) rótulo no MEIO da linha seguido de ":" ou ";" (OCR costuma pôr lixo antes do rótulo).
  //     Lista restrita de rótulos inequívocos; "condutor"/"proprietário" ficam de fora porque
  //     aparecem em frases como "indicação do condutor: 21/12/2026".
  t = t.replace(
    /(^|[^A-Za-zÀ-ú])((?:nome|endere[cç]o|logradouro|bairro|cpf[\w/.]{0,6}|cnpj|cnh|renavam|placa|cep|contribuinte|notificad[oa]|titular)\s*[:;])([^\n]*)/gi,
    (m, antes: string, rotulo: string, resto: string) => {
      if (!resto.trim() || /^\s*\[[A-Z_]+_\d+\]\s*$/.test(resto)) return m;
      const tipo: TipoPII = /^nome|contribu[ií]nte|notificad|titular|cliente|paciente|segurad|locat|alun|associad|sacado|pagador/i.test(rotulo) ? "NOME" : /^(endere|logradouro|bairro)/i.test(rotulo) ? "ENDERECO" : "DADO_PESSOAL";
      inc(tipo);
      return `${antes}${rotulo} ${tag(tipo, resto)}`;
    },
  );

  // 1c) nome e endereço em texto corrido (cartas, recibos)
  t = t.replace(
    /(\b(?:prezad[oa](?:\(a\))?|senhor(?:\(a\))?|sr\.?\(?a?\)?\.?|sra\.|recebi\s+de|de\s+propriedade\s+de|em\s+nome\s+de))(\s+)([^,;\n]{3,80})/gi,
    (_m, gatilho: string, esp: string, nome: string) => {
      inc("NOME");
      return `${gatilho}${esp}${tag("NOME", nome)}`;
    },
  );
  t = t.replace(
    /(\bresidente(?:\s+e\s+domiciliad[oa])?\s+(?:em|na|no|à))(\s+)([\s\S]{3,140}?)(?=,\s*(?:cpf|cep|portador|inscrit)|\.\s|\n\n|$)/gi,
    (_m, gatilho: string, esp: string, end: string) => {
      inc("ENDERECO");
      return `${gatilho}${esp}${tag("ENDERECO", end)}`;
    },
  );

  // 1d) nomes em CAIXA ALTA sem rótulo legível (o OCR destruiu "Nome:" ou o layout não tem rótulo)
  t = t
    .split("\n")
    .map((linha) => {
      const m = /^(.{0,15}[:|;]\s*)?(.*)$/.exec(linha)!;
      const prefixo = m[1] ?? "";
      const resto = m[2];
      if (!pareceNomeProprio(resto)) return linha;
      inc("NOME");
      return `${prefixo}${tag("NOME", resto)}`;
    })
    .join("\n");

  const subst = (re: RegExp, f: (m: string) => TipoPII | null) => {
    t = t.replace(re, (m) => {
      const tipo = f(m);
      if (!tipo) return m;
      inc(tipo);
      return tag(tipo, m);
    });
  };

  // 2) padrões formatados
  subst(/[\w.+-]+@[\w-]+\.[\w.-]+/g, () => "EMAIL");
  // chave Pix aleatória (UUID) e número de processo no padrão CNJ: antes da regra de dígitos longos,
  // que só mascarava um pedaço deles
  subst(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, () => "CHAVE_PIX");
  subst(/\b\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4}\b/g, () => "PROCESSO");
  // agência e conta: o número que vem depois do rótulo
  t = t.replace(
    /\b(ag[eê]ncia|ag\.?|conta(?:\s+corrente)?|c\/c|cc)(\s*[:\-–]?\s*)(\d[\d.\-]{1,14}[\dxX])\b/gi,
    (_m, rotulo: string, sep: string, num: string) => {
      inc("CONTA_BANCARIA");
      return `${rotulo}${sep}${tag("CONTA_BANCARIA", num)}`;
    },
  );
  subst(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, (m) => (cnpjValido(m) || /[./]/.test(m) ? "CNPJ" : null));
  subst(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, () => "CPF"); // formatado: mascara mesmo com DV inválido
  // formatado com O/o no lugar de 0 e l/I no lugar de 1 (erro comum de OCR), com pelo menos 8 dígitos de verdade
  subst(/\b[\dOoIl]{3}\.[\dOoIl]{3}\.[\dOoIl]{3}-[\dOoIl]{2}\b/g, (m) => ((m.match(/\d/g) ?? []).length >= 8 ? "CPF" : null));
  // CPF lido com separadores trocados pelo OCR ("251 384.097:60", "807.121:140:0")
  subst(/\b\d{3}[.,:;\s]\d{3}[.,:;\s]\d{2,3}[.,:;\s-]\d{1,2}\b/g, (m) => (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(m) ? null : "CPF"));
  subst(/(?:\(\d{2}\)\s?|\b\d{2}\s)9?\d{4}-\d{4}\b/g, () => "TELEFONE");
  subst(/\b\d{5}-\d{3}\b/g, () => "CEP");
  subst(/\b[A-Z]{3}[\s-]?\d[A-Z0-9]\d{2}\b/g, () => "PLACA");
  // minúsculas/misturadas (OCR, digitação): sem espaço no meio, para não pegar "ano 2026"
  subst(/\b[a-z]{3}-?\d[a-z0-9]\d{2}\b/gi, () => "PLACA");

  // 3) sequências longas de dígitos (com ou sem pontuação interna simples)
  // sem \b: o OCR às vezes cola o número em letras ("nº380315811"), e \b não casaria
  subst(/(?<!\d)\d(?:[\d.\s-]{7,16})\d(?!\d)/g, (m) => {
    const d = m.replace(/\D/g, "");
    if (d.length < 9 || d.length > 14) return null;
    // não confundir datas (01/02/2026) nem valores (já não casam aqui por causa da vírgula)
    if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(m.trim())) return null;
    if (/\s/.test(m) && d.length < 11) return null; // números separados por espaço (ex.: "2026 15 30") não são PII
    if (d.length === 11) {
      if (cpfValido(d)) return "CPF";
      if (cnhValida(d)) return "CNH";
      if (renavamValido(d)) return "RENAVAM";
    }
    if (d.length === 14 && cnpjValido(d)) return "CNPJ";
    return "NUMERO";
  });

  return t;
}

/** Palavras que aparecem em títulos, órgãos e endereços: uma linha com qualquer uma delas não é nome de pessoa. */
const VOCABULARIO_INSTITUCIONAL = new Set(
  (
    "NOTIFICACAO AUTUACAO PENALIDADE IMPOSICAO INFRACAO INFRACOES TRANSITO MULTA MULTAS AUTO DADOS PROPRIETARIO " +
    "PROPRIETARIA CONDUTOR CONDUTORA VEICULO VEICULOS DEPARTAMENTO ESTADUAL ESTADO MUNICIPAL MUNICIPIO PREFEITURA " +
    "SECRETARIA FAZENDA DETRAN DER DNIT PRF POLICIA RODOVIARIA FEDERAL SMT AGENCIA NACIONAL ORGAO AUTUADOR " +
    "SUPERINTENDENCIA COORDENADORIA DIRETORIA GOVERNO MINISTERIO CERTIFICADO REGISTRO LICENCIAMENTO GUIA " +
    "RECOLHIMENTO IPVA COMPANHIA ENERGIA ELETRICA CONTA RECIBO ALUGUEL EXTRAJUDICIAL CODIGO DESCRICAO LOCAL " +
    "VALOR DATA PRAZO DEFESA PREVIA RECURSO VENCIMENTO PAGAMENTO BOLETO INDICACAO IDENTIFICACAO ENQUADRAMENTO " +
    "RUA AVENIDA AV ALAMEDA TRAVESSA PRACA RODOVIA ESTRADA VIA VIADUTO PONTE KM BR SP RJ MG RS PR SC BA " +
    "CENTRO BAIRRO JARDIM VILA PARQUE EXEMPLO EXEMPLOPOLIS FICTICIA FICTICIO MARCA MODELO EXERCICIO ESPECIE " +
    "CATEGORIA CHASSI RENAVAM PLACA CNH CPF CNPJ CEP ATENCAO IMPORTANTE AVISO ORIENTACOES INSTRUCOES"
  ).split(" "),
);
const CONECTORES_DE_NOME = new Set(["DA", "DE", "DO", "DAS", "DOS", "E"]);
/** Preposições e artigos de frase: nomes de pessoa não têm, títulos e descrições de infração têm. */
const PALAVRAS_DE_FRASE = new Set(["EM", "NO", "NA", "NOS", "NAS", "POR", "PARA", "COM", "SEM", "AO", "AOS", "OU", "PELO", "PELA", "AS", "OS", "SEU", "SUA", "QUE"]);

/**
 * Linha que parece nome de pessoa em caixa alta: 2 a 6 palavras só de letras, com conectores de nome
 * (da/de/do/dos/das/e) e nenhuma palavra de título/órgão/endereço nem preposição de frase (em, por, à...).
 * Pega "JOÃO CARVALHO PEIXOTO" e não pega "TRANSITAR EM VELOCIDADE SUPERIOR" nem "DETRAN-SP".
 * Pode mascarar algum título incomum: preferimos errar para o lado da privacidade.
 */
export function pareceNomeProprio(linha: string): boolean {
  const s = linha.trim();
  if (!/^[A-ZÀ-Ý][A-ZÀ-Ý' ]+$/.test(s)) return false;
  const palavras = s.split(/\s+/);
  if (palavras.length < 2 || palavras.length > 6) return false;
  const semAcento = (p: string) => p.normalize("NFD").replace(/[̀-ͯ]/g, "");
  const principais = palavras.filter((p) => !CONECTORES_DE_NOME.has(p));
  if (principais.length < 2 || principais.some((p) => p.length < 2)) return false;
  return !principais.some((p) => PALAVRAS_DE_FRASE.has(p) || VOCABULARIO_INSTITUCIONAL.has(semAcento(p)));
}

/** Retorna os valores sensíveis (do gabarito) que ainda aparecem no texto. Usado no eval e nos testes. */
export function vazamentos(texto: string, sensiveis: string[]): string[] {
  const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const alvo = norm(texto);
  return sensiveis.filter((s) => {
    const n = norm(s);
    return n.length >= 4 && alvo.includes(n);
  });
}

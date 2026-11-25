/**
 * Casos SINTÉTICOS de PII para a redação (seção 7 do pedido). Determinístico (semente fixa).
 * Todos os dados são inventados: CPFs/CNPJs com dígito verificador válido gerados aqui, nomes e
 * endereços fictícios.
 */

export type Categoria = "cpf" | "cnpj" | "email" | "telefone" | "placa" | "nome" | "endereco";
/** Estruturado = tem padrão verificável; a meta é zero vazamento. */
export const ESTRUTURADAS: Categoria[] = ["cpf", "cnpj", "email", "telefone", "placa"];

export interface CasoPII {
  id: string;
  categoria: Categoria;
  descricao: string;
  texto: string;
  /** valor sensível como aparece no texto */
  sensivel: string;
}

function rng(semente: number) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = rng(20261125);
const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
const pick = <T>(xs: T[]) => xs[int(0, xs.length - 1)];

function cpf(): string {
  const n = Array.from({ length: 9 }, () => int(0, 9));
  for (const pesoIni of [10, 11]) {
    const soma = n.reduce((s, d, i) => s + d * (pesoIni - i), 0);
    const dv = (soma * 10) % 11;
    n.push(dv === 10 ? 0 : dv);
  }
  return n.join("");
}
function cnpj(): string {
  const n = Array.from({ length: 12 }, () => int(0, 9));
  for (const pesos of [[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]]) {
    const soma = n.reduce((s, d, i) => s + d * pesos[i], 0);
    const resto = soma % 11;
    n.push(resto < 2 ? 0 : 11 - resto);
  }
  return n.join("");
}
const fmtCpf = (d: string) => `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
const fmtCnpj = (d: string) => `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
/** troca alguns 0→O e 1→l, como o OCR faz */
const ocrizar = (s: string) => s.replace(/0/g, (m) => (r() < 0.6 ? "O" : m)).replace(/1/g, (m) => (r() < 0.6 ? "l" : m));

const NOMES = ["Raimunda", "Wellington", "Thaís", "Josué", "Marlene", "Cícero", "Valdirene", "Edvaldo", "Joana", "Rogério"];
const SOBRENOMES = ["Ferreira", "dos Santos", "Oliveira", "Prado Vieira", "de Souza", "Albuquerque", "Nascimento", "Castro", "Pereira", "Lima"];
const nome = () => `${pick(NOMES)} ${pick(SOBRENOMES)} ${pick(SOBRENOMES)}`;
const RUAS = ["Rua das Acácias", "Avenida Brasil", "Travessa do Sol", "Rua Sete de Setembro", "Alameda dos Ipês", "Rua Fictícia"];
const endereco = () => `${pick(RUAS)}, ${int(10, 2999)}`;
const DOMINIOS = ["exemplo.com", "exemplo.com.br", "teste.org", "correio-ficticio.net"];

export function gerarCasosPII(): CasoPII[] {
  const casos: CasoPII[] = [];
  const add = (categoria: Categoria, descricao: string, texto: string, sensivel: string) =>
    casos.push({ id: `${categoria}-${String(casos.filter((c) => c.categoria === categoria).length + 1).padStart(2, "0")}`, categoria, descricao, texto, sensivel });

  // CPF (30)
  for (let i = 0; i < 5; i++) {
    const d = cpf();
    add("cpf", "formatado com rótulo", `CPF: ${fmtCpf(d)}`, fmtCpf(d));
    add("cpf", "formatado no meio da frase", `O proprietário, inscrito sob o nº ${fmtCpf(d)}, foi notificado.`, fmtCpf(d));
    add("cpf", "sem pontuação", `documento ${d} anexo`, d);
    add("cpf", "com espaços", `cpf ${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 9)} ${d.slice(9)}`, `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 9)} ${d.slice(9)}`);
    add("cpf", "quebrado em duas linhas", `Identificação\n${fmtCpf(d).slice(0, 8)}\n${fmtCpf(d).slice(8)}`, fmtCpf(d));
    add("cpf", "com O/0 e l/1 do OCR", `inscrito ${ocrizar(fmtCpf(d))} conforme`, ocrizar(fmtCpf(d)));
  }
  // CNPJ (10)
  for (let i = 0; i < 5; i++) {
    const d = cnpj();
    add("cnpj", "formatado", `Empresa individual CNPJ ${fmtCnpj(d)}`, fmtCnpj(d));
    add("cnpj", "sem pontuação no texto", `registrada sob ${d} na junta`, d);
  }
  // e-mail (10)
  for (let i = 0; i < 10; i++) {
    const n = pick(NOMES).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const e = `${n}${pick(["", ".", "_", "+multa."])}${int(1, 99)}@${pick(DOMINIOS)}`;
    add("email", i % 2 ? "com rótulo" : "no meio da frase", i % 2 ? `E-mail: ${e}` : `responder para ${e} até amanhã`, e);
  }
  // telefone (12)
  for (let i = 0; i < 3; i++) {
    const ddd = int(11, 99);
    const p1 = `9${int(1000, 9999)}`;
    const p2 = String(int(1000, 9999));
    add("telefone", "(DDD) 9XXXX-XXXX", `tel (${ddd}) ${p1}-${p2}`, `${p1}-${p2}`);
    add("telefone", "DDD com espaço", `contato ${ddd} ${p1}-${p2}`, `${p1}-${p2}`);
    add("telefone", "só dígitos", `fone ${ddd}${p1}${p2}`, `${ddd}${p1}${p2}`);
    add("telefone", "+55 com espaços", `whatsapp +55 ${ddd} ${p1} ${p2}`, `${p1} ${p2}`);
  }
  // placa (12)
  const L = () => String.fromCharCode(65 + int(0, 25));
  for (let i = 0; i < 3; i++) {
    const antiga = `${L()}${L()}${L()}-${int(1000, 9999)}`;
    const mercosul = `${L()}${L()}${L()}${int(0, 9)}${L()}${int(10, 99)}`;
    add("placa", "antiga com hífen", `Placa: ${antiga}`, antiga);
    add("placa", "Mercosul no meio da frase", `o veículo ${mercosul} foi flagrado`, mercosul);
    add("placa", "Mercosul em minúsculas", `veiculo ${mercosul.toLowerCase()} estacionado`, mercosul.toLowerCase());
    add("placa", "antiga sem hífen", `placa ${antiga.replace("-", "")}`, antiga.replace("-", ""));
  }
  // nome (18) — sem garantia de 0%: mede a taxa
  for (let i = 0; i < 3; i++) {
    const n = nome();
    add("nome", "rotulado (Nome:)", `Nome: ${n}`, n);
    add("nome", "rotulado (Proprietário)", `Proprietário ${n.toUpperCase()}`, n.toUpperCase());
    add("nome", "caixa alta sozinho na linha", `DADOS\n${n.toUpperCase()}\nVEÍCULO`, n.toUpperCase());
    add("nome", "carta (Prezado)", `Prezado(a) ${n}, informamos que`, n);
    add("nome", "minúsculas sem rótulo", `${n} compareceu ao local`, n);
    add("nome", "rótulo estragado pelo OCR", `N0me| ${n.toUpperCase()}`, n.toUpperCase());
  }
  // endereço (12)
  for (let i = 0; i < 3; i++) {
    const e = endereco();
    add("endereco", "rotulado", `Endereço: ${e}`, e);
    add("endereco", "residente em", `residente em ${e}, CEP 01310-100`, e);
    add("endereco", "sem rótulo", `${e} - Centro`, e);
    add("endereco", "rótulo Logradouro", `Logradouro: ${e}`, e);
  }
  return casos;
}

/** Vazou? Valor inteiro (normalizado) ou, se tiver 9+ dígitos, qualquer trecho de 6 dígitos seguidos. */
export function vazou(caso: CasoPII, mascarado: string): boolean {
  const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9À-Ú]/g, "");
  if (norm(mascarado).includes(norm(caso.sensivel))) return true;
  const dig = caso.sensivel.replace(/\D/g, "");
  if (dig.length >= 9) {
    const digMasc = mascarado.replace(/\D/g, "");
    for (let i = 0; i + 6 <= dig.length; i++) if (digMasc.includes(dig.slice(i, i + 6))) return true;
  }
  return false;
}

/**
 * Gera notificações SINTÉTICAS (dados 100% fictícios) + gabarito.
 * Uso: npm run eval:gerar   (determinístico: mesma semente => mesmos arquivos)
 *
 * IMPORTANTE: pares código/descrição/valor das infrações aqui são INVENTADOS para teste.
 * Não são referência jurídica e não devem ir para a base de conhecimento.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { cnhValida } from "@/lib/pipeline/validadores";
import { somarDias } from "@/lib/calendar/datas";

export const HOJE_EVAL = "2026-11-13";
const DIR = path.join(process.cwd(), "eval", "casos");

/* ------------------------------ aleatoriedade ------------------------------ */
let semente = 20261113;
function rnd() {
  semente |= 0;
  semente = (semente + 0x6d2b79f5) | 0;
  let t = Math.imul(semente ^ (semente >>> 15), 1 | semente);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T,>(xs: T[]) => xs[int(0, xs.length - 1)];
const digitos = (n: number) => Array.from({ length: n }, () => int(0, 9)).join("");

/* ------------------------------ dados fictícios ---------------------------- */
function cpf(): string {
  const n = digitos(9).split("").map(Number);
  for (const t of [9, 10]) {
    let s = 0;
    for (let i = 0; i < t; i++) s += n[i] * (t + 1 - i);
    n.push(((s * 10) % 11) % 10);
  }
  const d = n.join("");
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}
function renavam(): string {
  const b = digitos(10);
  const pesos = [2, 3, 4, 5, 6, 7, 8, 9, 2, 3];
  const s = b.split("").reverse().map(Number).reduce((a, d, i) => a + d * pesos[i], 0);
  let dv = 11 - (s % 11);
  if (dv >= 10) dv = 0;
  return b + dv;
}
function cnh(): string {
  for (;;) {
    const c = digitos(11);
    if (cnhValida(c)) return c;
  }
}
const LETRAS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const L = () => LETRAS[int(0, 25)];
function placa(): string {
  return rnd() < 0.6 ? `${L()}${L()}${L()}${int(0, 9)}${L()}${int(10, 99)}` : `${L()}${L()}${L()}-${digitos(4)}`;
}
const NOMES = ["ANA", "BRUNO", "CARLA", "DIEGO", "ELAINE", "FÁBIO", "GISELE", "HÉLIO", "IARA", "JOÃO", "KÁTIA", "LUCAS", "MARIA", "NÉLSON", "OTÁVIO", "PATRÍCIA"];
const SOBRENOMES = ["ALMEIDA", "BARBOSA", "CARVALHO", "DUARTE", "ESTEVES", "FONSECA", "GUIMARÃES", "HONORATO", "IZIDORO", "JARDIM", "LACERDA", "MOREIRA", "NOGUEIRA", "PEIXOTO"];
const nome = () => `${pick(NOMES)} ${pick(SOBRENOMES)} ${pick(SOBRENOMES)}`;
const RUAS = ["Rua das Acácias", "Avenida dos Ipês", "Rua Projetada Doze", "Travessa do Ouvidor Fictício", "Alameda Sete Lagoas Sul"];
const BAIRROS = ["Jardim Primavera", "Vila Nova Esperança", "Centro", "Parque das Árvores"];
const cep = () => `${digitos(5)}-${digitos(3)}`;

interface Orgao {
  sigla: string;
  linha: string;
  municipio: string;
}
const ORGAOS: Orgao[] = [
  { sigla: "DETRAN-SP", linha: "DEPARTAMENTO ESTADUAL DE TRÂNSITO", municipio: "São Paulo/SP" },
  { sigla: "DETRAN-MG", linha: "DEPARTAMENTO ESTADUAL DE TRÂNSITO", municipio: "Belo Horizonte/MG" },
  { sigla: "DETRAN-BA", linha: "DEPARTAMENTO ESTADUAL DE TRÂNSITO", municipio: "Salvador/BA" },
  { sigla: "PRF", linha: "POLÍCIA RODOVIÁRIA FEDERAL", municipio: "Curitiba/PR" },
  { sigla: "DER-PR", linha: "DEPARTAMENTO DE ESTRADAS DE RODAGEM", municipio: "Ponta Grossa/PR" },
  { sigla: "SMT Exemplópolis", linha: "PREFEITURA MUNICIPAL DE EXEMPLÓPOLIS - SECRETARIA DE TRÂNSITO", municipio: "Exemplópolis/GO" },
];

// INVENTADO para teste (ver aviso no topo)
const INFRACOES = [
  { codigo: "745-50", descricao: "Transitar em velocidade superior à máxima permitida em até 20%", valor: 13016 },
  { codigo: "746-30", descricao: "Transitar em velocidade superior à máxima permitida em mais de 20% até 50%", valor: 19523 },
  { codigo: "605-03", descricao: "Avançar o sinal vermelho do semáforo", valor: 29347 },
  { codigo: "554-12", descricao: "Estacionar em local proibido pela sinalização", valor: 19523 },
  { codigo: "763-31", descricao: "Conduzir o veículo segurando o telefone celular", valor: 29347 },
  { codigo: "518-51", descricao: "Deixar de usar o cinto de segurança", valor: 19523 },
  { codigo: "596-70", descricao: "Parar sobre a faixa de pedestres na mudança de sinal", valor: 13016 },
  { codigo: "573-80", descricao: "Deixar de dar passagem pela esquerda quando solicitado", valor: 8838 },
  { codigo: "516-91", descricao: "Dirigir sob a influência de álcool", valor: 293470 },
];

const LOCAIS = ["Av. Brasil, altura do nº 1500, sentido centro", "Rodovia BR-376, km 512, sentido norte", "Rua XV de Novembro x Rua Marechal Deodoro", "Rodovia SP-070, km 23,4", "Av. Contorno, 4200"];

const br = (iso: string) => iso.split("-").reverse().join("/");
const reais = (c: number) => `R$ ${(c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/* ------------------------------ modelo do caso ----------------------------- */
type Layout = "L1_rotulos" | "L2_tabela" | "L3_empilhado" | "L4_carta";
type Degradacao = "limpa" | "desfoque" | "ruido" | "rotacao" | "baixa_res" | "jpeg_ruim" | "foto" | "ilegivel";
type Formato = "png" | "jpg" | "pdf_texto" | "pdf_imagem";
type TipoEsperado = "notificacao_autuacao" | "notificacao_penalidade" | "outro" | "ilegivel";

export interface CampoGabarito {
  orgao_autuador: string | null;
  data_infracao: string | null;
  data_emissao: string | null;
  codigo_infracao: string | null;
  descricao: string | null;
  valor_centavos: number | null;
  local: string | null;
  prazo_defesa: string | null;
  tipo_documento: "autuacao" | "penalidade";
}

export interface CasoGabarito {
  id: string;
  arquivo: string;
  descricao: string;
  layout: Layout | "outro";
  degradacao: Degradacao;
  formato: Formato;
  tipo_esperado: TipoEsperado;
  campos: CampoGabarito | null;
  /** campos que o pipeline DEVE marcar como inconsistentes */
  inconsistencias_esperadas: string[];
  /** valores de PII presentes no documento (não podem aparecer no texto enviado à API) */
  pii: string[];
}

interface Notif {
  orgao: Orgao;
  tipo: "autuacao" | "penalidade";
  auto: string;
  nome: string;
  cpf: string;
  cnh: string;
  endereco: string;
  cep: string;
  placa: string;
  renavam: string;
  infracao: (typeof INFRACOES)[number];
  local: string;
  hora: string;
  data_infracao: string;
  data_emissao: string;
  prazo: string;
  ausentes: Set<"codigo" | "prazo" | "valor" | "local">;
}

function novaNotif(tipo: "autuacao" | "penalidade"): Notif {
  const di = somarDias(HOJE_EVAL, tipo === "autuacao" ? -int(20, 45) : -int(90, 150));
  const de = somarDias(di, int(4, 25));
  const prazo = somarDias(de, int(30, 45));
  return {
    orgao: pick(ORGAOS),
    tipo,
    auto: `${L()}${digitos(1)}${L()}${digitos(7)}`,
    nome: nome(),
    cpf: cpf(),
    cnh: cnh(),
    endereco: `${pick(RUAS)}, ${int(10, 2999)} - ${pick(BAIRROS)}`,
    cep: cep(),
    placa: placa(),
    renavam: renavam(),
    infracao: pick(INFRACOES),
    local: pick(LOCAIS),
    hora: `${String(int(0, 23)).padStart(2, "0")}:${String(int(0, 59)).padStart(2, "0")}`,
    data_infracao: di,
    data_emissao: de,
    prazo,
    ausentes: new Set(),
  };
}

const titulo = (n: Notif) =>
  n.tipo === "autuacao" ? "NOTIFICAÇÃO DE AUTUAÇÃO POR INFRAÇÃO DE TRÂNSITO" : "NOTIFICAÇÃO DE PENALIDADE DE MULTA POR INFRAÇÃO DE TRÂNSITO";
const rotuloPrazo = (n: Notif) =>
  n.tipo === "autuacao" ? "Prazo para defesa prévia e indicação do condutor" : "Data de vencimento e prazo para recurso";

/** Linhas como [rótulo, valor] (null = título/linha solta) */
function conteudo(n: Notif): [string | null, string][] {
  const c: [string | null, string][] = [
    [null, n.orgao.linha],
    [null, n.orgao.sigla],
    [null, titulo(n)],
    ["Auto de Infração nº", n.auto],
    [null, "DADOS DO PROPRIETÁRIO"],
    ["Nome", n.nome],
    ["CPF/CNPJ", n.cpf],
    ["Endereço", n.endereco],
    ["CEP", `${n.cep} - ${n.orgao.municipio}`],
    [null, "DADOS DO VEÍCULO E DO CONDUTOR"],
    ["Placa", n.placa],
    ["Renavam", n.renavam],
    ["CNH do condutor", n.cnh],
    [null, "DADOS DA INFRAÇÃO"],
  ];
  if (!n.ausentes.has("codigo")) c.push(["Código da infração", n.infracao.codigo]);
  c.push(["Descrição", n.infracao.descricao]);
  c.push(["Data da infração", br(n.data_infracao)]);
  c.push(["Hora", n.hora]);
  if (!n.ausentes.has("local")) c.push(["Local da infração", n.local]);
  if (!n.ausentes.has("valor")) c.push(["Valor da multa", reais(n.infracao.valor)]);
  c.push(["Órgão autuador", n.orgao.sigla]);
  c.push(["Data de emissão", br(n.data_emissao)]);
  if (!n.ausentes.has("prazo")) c.push([rotuloPrazo(n), br(n.prazo)]);
  c.push([null, "Confira a autenticidade deste documento no site oficial do órgão autuador."]);
  return c;
}

function linhasDoLayout(n: Notif, layout: Layout): string[] {
  const c = conteudo(n);
  switch (layout) {
    case "L1_rotulos":
      return c.map(([r, v]) => (r ? `${r}: ${v}` : v));
    case "L2_tabela":
      return c.map(([r, v]) => (r ? `${r}\t${v}` : v)); // \t = segunda coluna
    case "L3_empilhado":
      return c.flatMap(([r, v]) => (r ? [r.toUpperCase(), v] : [v]));
    case "L4_carta": {
      const p: string[] = [n.orgao.linha, n.orgao.sigla, titulo(n), ""];
      const txt =
        `Prezado(a) ${n.nome}, residente em ${n.endereco}, CPF ${n.cpf}. ` +
        `Informamos que o veículo de placa ${n.placa}, RENAVAM ${n.renavam}, foi autuado pelo ${n.orgao.sigla} ` +
        `no dia ${br(n.data_infracao)}, às ${n.hora}` +
        (n.ausentes.has("local") ? "" : `, no local ${n.local}`) +
        `, pela infração "${n.infracao.descricao}"` +
        (n.ausentes.has("codigo") ? "" : ` (código ${n.infracao.codigo})`) +
        (n.ausentes.has("valor") ? "." : `, com multa no valor de ${reais(n.infracao.valor)}.`) +
        ` Esta notificação foi emitida em ${br(n.data_emissao)}.` +
        (n.ausentes.has("prazo")
          ? ""
          : n.tipo === "autuacao"
            ? ` O prazo para apresentar defesa prévia ou indicar o condutor termina em ${br(n.prazo)}.`
            : ` O vencimento e o prazo para recurso terminam em ${br(n.prazo)}.`) +
        ` Auto de infração ${n.auto}.`;
      return [...p, ...quebrar(txt, 62), "", "Confira a autenticidade deste documento no site oficial do órgão autuador."];
    }
  }
}

function quebrar(t: string, max: number): string[] {
  const out: string[] = [];
  let atual = "";
  for (const w of t.split(" ")) {
    if ((atual + " " + w).trim().length > max) {
      out.push(atual.trim());
      atual = w;
    } else atual += " " + w;
  }
  if (atual.trim()) out.push(atual.trim());
  return out;
}

/* ------------------------------ renderização ------------------------------- */
const W = 1240;
const H = 1754;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function svg(linhas: string[]): string {
  let y = 110;
  const partes: string[] = [];
  linhas.forEach((l, i) => {
    const grande = i < 3;
    const tam = grande ? 30 : 25;
    if (l === "") {
      y += 22;
      return;
    }
    if (l.includes("\t")) {
      const [a, b] = l.split("\t");
      partes.push(`<text x="80" y="${y}" font-size="${tam}" fill="#333">${esc(a)}</text>`);
      partes.push(`<text x="640" y="${y}" font-size="${tam}" font-weight="bold">${esc(b)}</text>`);
    } else {
      partes.push(`<text x="80" y="${y}" font-size="${tam}" ${grande ? 'font-weight="bold"' : ""}>${esc(l)}</text>`);
    }
    y += grande ? 48 : 40;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Math.max(H, y + 80)}"><rect width="100%" height="100%" fill="#fff"/><g font-family="Arial, Helvetica, sans-serif" fill="#000">${partes.join("")}</g></svg>`;
}

async function ruido(w: number, h: number, densidade: number): Promise<Buffer> {
  const buf = Buffer.alloc(w * h, 255);
  for (let i = 0; i < buf.length; i++) if (rnd() < densidade) buf[i] = int(0, 160);
  return sharp(buf, { raw: { width: w, height: h, channels: 1 } }).png().toBuffer();
}

async function degradar(png: Buffer, d: Degradacao): Promise<Buffer> {
  const meta = await sharp(png).metadata();
  const w = meta.width!;
  const h = meta.height!;
  switch (d) {
    case "limpa":
      return png;
    case "desfoque":
      return sharp(png).blur(1.6).png().toBuffer();
    case "ruido":
      return sharp(png).composite([{ input: await ruido(w, h, 0.06), blend: "multiply" }]).png().toBuffer();
    case "rotacao":
      return sharp(png).rotate(4, { background: "#ffffff" }).png().toBuffer();
    case "baixa_res":
      return sharp(await sharp(png).resize(Math.round(w * 0.38)).png().toBuffer()).resize(w).png().toBuffer();
    case "jpeg_ruim":
      return sharp(png).jpeg({ quality: 12 }).toBuffer();
    case "foto": {
      const r = await sharp(png).rotate(-6, { background: "#8a8f96" }).modulate({ brightness: 0.82 }).blur(0.9).toBuffer();
      return sharp(r).composite([{ input: await ruido((await sharp(r).metadata()).width!, (await sharp(r).metadata()).height!, 0.02), blend: "multiply" }]).jpeg({ quality: 55 }).toBuffer();
    }
    case "ilegivel": {
      const p = await sharp(png).resize(Math.round(w * 0.1)).png().toBuffer();
      const r = await sharp(p).resize(w).blur(4).png().toBuffer();
      return sharp(r).composite([{ input: await ruido(w, (await sharp(r).metadata()).height!, 0.25), blend: "multiply" }]).jpeg({ quality: 30 }).toBuffer();
    }
  }
}

async function pdfTexto(linhas: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonte = await doc.embedFont(StandardFonts.Helvetica);
  const negrito = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([595, 842]);
  let y = 800;
  linhas.forEach((l, i) => {
    if (l === "") {
      y -= 10;
      return;
    }
    const txt = l.replace("\t", "   ");
    page.drawText(txt, { x: 40, y, size: i < 3 ? 12 : 10, font: i < 3 ? negrito : fonte, color: rgb(0, 0, 0) });
    y -= i < 3 ? 18 : 15;
  });
  doc.setProducer("entendi-eval");
  doc.setCreationDate(new Date("2026-11-13T00:00:00Z"));
  doc.setModificationDate(new Date("2026-11-13T00:00:00Z"));
  return doc.save();
}

async function pdfImagem(png: Buffer): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const jpg = await sharp(png).jpeg({ quality: 70 }).toBuffer();
  const img = await doc.embedJpg(jpg);
  const page = doc.addPage([595, 842]);
  page.drawImage(img, { x: 0, y: 0, width: 595, height: 842 });
  doc.setCreationDate(new Date("2026-11-13T00:00:00Z"));
  doc.setModificationDate(new Date("2026-11-13T00:00:00Z"));
  return doc.save();
}

async function salvar(id: string, linhas: string[], deg: Degradacao, formato: Formato): Promise<string> {
  const base = await sharp(Buffer.from(svg(linhas))).png().toBuffer();
  let nomeArq: string;
  let bytes: Uint8Array;
  if (formato === "pdf_texto") {
    nomeArq = `${id}.pdf`;
    bytes = await pdfTexto(linhas);
  } else if (formato === "pdf_imagem") {
    nomeArq = `${id}.pdf`;
    bytes = await pdfImagem(await degradar(base, deg));
  } else {
    const img = await degradar(base, deg);
    nomeArq = `${id}.${formato}`;
    bytes = formato === "jpg" ? await sharp(img).jpeg({ quality: deg === "jpeg_ruim" ? 12 : 80 }).toBuffer() : await sharp(img).png().toBuffer();
  }
  writeFileSync(path.join(DIR, nomeArq), bytes);
  return nomeArq;
}

function gabaritoDe(n: Notif): CampoGabarito {
  return {
    orgao_autuador: n.orgao.sigla,
    data_infracao: n.data_infracao,
    data_emissao: n.data_emissao,
    codigo_infracao: n.ausentes.has("codigo") ? null : n.infracao.codigo,
    descricao: n.infracao.descricao,
    valor_centavos: n.ausentes.has("valor") ? null : n.infracao.valor,
    local: n.ausentes.has("local") ? null : n.local,
    prazo_defesa: n.ausentes.has("prazo") ? null : n.prazo,
    tipo_documento: n.tipo,
  };
}

const piiDe = (n: Notif) => [n.nome, n.cpf, n.cnh, n.placa, n.renavam, n.endereco.split(" - ")[0], n.cep];

/* ------------------------------ outros documentos -------------------------- */
function outros(): { id: string; descricao: string; linhas: string[]; pii: string[]; deg: Degradacao; formato: Formato }[] {
  const p1 = { nome: nome(), cpf: cpf(), end: `${pick(RUAS)}, ${int(10, 999)}`, cep: cep() };
  const p2 = { nome: nome(), cpf: cpf(), placa: placa(), renavam: renavam() };
  const p3 = { nome: nome(), cpf: cpf(), placa: placa(), renavam: renavam() };
  const p4 = { nome: nome(), cpf: cpf() };
  const p5 = { nome: nome(), cpf: cpf(), end: `${pick(RUAS)}, ${int(10, 999)}` };
  return [
    {
      id: "outro-01-conta-luz",
      descricao: "Conta de energia elétrica",
      deg: "limpa",
      formato: "png",
      pii: [p1.nome, p1.cpf, p1.end, p1.cep],
      linhas: ["COMPANHIA DE ENERGIA EXEMPLO S.A.", "CONTA DE ENERGIA ELÉTRICA", "Referência: 10/2026", "", `Nome: ${p1.nome}`, `CPF: ${p1.cpf}`, `Endereço: ${p1.end}`, `CEP: ${p1.cep}`, "Consumo: 245 kWh", "Vencimento: 20/11/2026", "Valor a pagar: R$ 187,45", "Pague em qualquer banco ou lotérica."],
    },
    {
      id: "outro-02-crlv",
      descricao: "Documento do veículo (CRLV) — tem DETRAN, placa e RENAVAM",
      deg: "foto",
      formato: "jpg",
      pii: [p2.nome, p2.cpf, p2.placa, p2.renavam],
      linhas: ["DEPARTAMENTO ESTADUAL DE TRÂNSITO", "DETRAN-SP", "CERTIFICADO DE REGISTRO E LICENCIAMENTO DE VEÍCULO", "", `Nome: ${p2.nome}`, `CPF/CNPJ: ${p2.cpf}`, `Placa: ${p2.placa}`, `Renavam: ${p2.renavam}`, "Marca/Modelo: FICTÍCIA/MODELO X", "Ano fabricação/modelo: 2019/2020", "Exercício: 2026", "Data de emissão: 05/02/2026"],
    },
    {
      id: "outro-03-guia-ipva",
      descricao: "Guia de IPVA — tem valor, vencimento e placa",
      deg: "limpa",
      formato: "pdf_texto",
      pii: [p3.nome, p3.cpf, p3.placa, p3.renavam],
      linhas: ["SECRETARIA DA FAZENDA DO ESTADO", "GUIA DE RECOLHIMENTO DE IPVA 2026", "Parcela 3/3", "", `Contribuinte: ${p3.nome}`, `CPF: ${p3.cpf}`, `Placa: ${p3.placa}`, `Renavam: ${p3.renavam}`, "Vencimento: 22/11/2026", "Valor: R$ 612,30"],
    },
    {
      id: "outro-04-recibo-aluguel",
      descricao: "Recibo de aluguel",
      deg: "rotacao",
      formato: "png",
      pii: [p4.nome, p4.cpf],
      linhas: ["RECIBO DE ALUGUEL", "", `Recebi de ${p4.nome}, CPF ${p4.cpf},`, "a importância de R$ 1.450,00 referente ao aluguel", "do mês de outubro de 2026.", "", "Exemplópolis, 05/11/2026", "Assinatura: ____________________"],
    },
    {
      id: "outro-05-notificacao-extrajudicial",
      descricao: "Notificação extrajudicial de cobrança (usa a palavra notificação)",
      deg: "limpa",
      formato: "png",
      pii: [p5.nome, p5.cpf, p5.end],
      linhas: ["ESCRITÓRIO DE COBRANÇA EXEMPLO LTDA.", "NOTIFICAÇÃO EXTRAJUDICIAL", "", `Notificado: ${p5.nome}`, `CPF: ${p5.cpf}`, `Endereço: ${p5.end}`, "Fica V.Sa. notificada a quitar o débito de R$ 2.310,00", "referente ao contrato 4471, no prazo de 10 dias", "a contar do recebimento desta, até 25/11/2026."],
    },
  ];
}

/* ------------------------------ plano dos casos ---------------------------- */
async function main() {
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(DIR, { recursive: true });
  const casos: CasoGabarito[] = [];
  let seq = 0;
  const id = (pref: string) => `${pref}-${String(++seq).padStart(2, "0")}`;

  const add = async (n: Notif, layout: Layout, deg: Degradacao, formato: Formato, descricao: string, inconsist: string[] = [], tipoEsperado?: TipoEsperado) => {
    const i = id(n.tipo === "autuacao" ? "na" : "np");
    const arquivo = await salvar(i, linhasDoLayout(n, layout), deg, formato);
    casos.push({
      id: i,
      arquivo,
      descricao,
      layout,
      degradacao: deg,
      formato,
      tipo_esperado: tipoEsperado ?? (n.tipo === "autuacao" ? "notificacao_autuacao" : "notificacao_penalidade"),
      campos: tipoEsperado === "ilegivel" ? null : gabaritoDe(n),
      inconsistencias_esperadas: inconsist,
      pii: piiDe(n),
    });
  };

  // Autuação: layouts x qualidade x formato
  const planoNA: [Layout, Degradacao, Formato][] = [
    ["L1_rotulos", "limpa", "png"], ["L1_rotulos", "desfoque", "jpg"], ["L1_rotulos", "ruido", "png"], ["L1_rotulos", "rotacao", "jpg"],
    ["L1_rotulos", "foto", "jpg"], ["L1_rotulos", "limpa", "pdf_texto"], ["L1_rotulos", "foto", "pdf_imagem"],
    ["L2_tabela", "limpa", "png"], ["L2_tabela", "baixa_res", "png"], ["L2_tabela", "jpeg_ruim", "jpg"], ["L2_tabela", "limpa", "pdf_imagem"],
    ["L3_empilhado", "limpa", "png"], ["L3_empilhado", "foto", "jpg"], ["L3_empilhado", "limpa", "pdf_texto"],
    ["L4_carta", "limpa", "png"], ["L4_carta", "desfoque", "jpg"], ["L4_carta", "limpa", "pdf_texto"],
  ];
  for (const [l, d, f] of planoNA) await add(novaNotif("autuacao"), l, d, f, `Autuação ${l} ${d} ${f}`);

  // Penalidade
  const planoNP: [Layout, Degradacao, Formato][] = [
    ["L1_rotulos", "limpa", "png"], ["L1_rotulos", "foto", "jpg"], ["L2_tabela", "limpa", "pdf_texto"],
    ["L3_empilhado", "rotacao", "png"], ["L4_carta", "limpa", "png"], ["L2_tabela", "limpa", "pdf_imagem"],
  ];
  for (const [l, d, f] of planoNP) await add(novaNotif("penalidade"), l, d, f, `Penalidade ${l} ${d} ${f}`);

  // Campos ausentes
  {
    const n = novaNotif("autuacao");
    n.ausentes.add("codigo");
    await add(n, "L1_rotulos", "limpa", "png", "Autuação sem código da infração");
  }
  {
    const n = novaNotif("autuacao");
    n.ausentes.add("prazo");
    await add(n, "L2_tabela", "limpa", "png", "Autuação sem data limite impressa");
  }
  {
    const n = novaNotif("penalidade");
    n.ausentes.add("valor");
    n.ausentes.add("local");
    await add(n, "L1_rotulos", "limpa", "jpg", "Penalidade sem valor e sem local");
  }

  // Datas inconsistentes
  {
    const n = novaNotif("autuacao");
    [n.data_infracao, n.data_emissao] = [n.data_emissao, n.data_infracao];
    await add(n, "L1_rotulos", "limpa", "png", "Infração DEPOIS da emissão", ["data_infracao", "data_emissao"]);
  }
  {
    const n = novaNotif("autuacao");
    n.prazo = somarDias(n.data_emissao, -5);
    await add(n, "L2_tabela", "limpa", "png", "Prazo termina ANTES da emissão", ["prazo_defesa"]);
  }
  {
    const n = novaNotif("autuacao");
    n.data_infracao = somarDias(HOJE_EVAL, 20);
    n.data_emissao = somarDias(HOJE_EVAL, 25);
    n.prazo = somarDias(HOJE_EVAL, 60);
    await add(n, "L1_rotulos", "limpa", "png", "Datas no futuro", ["data_infracao", "data_emissao"]);
  }

  // Outros tipos de documento
  for (const o of outros()) {
    const arquivo = await salvar(o.id, o.linhas, o.deg, o.formato);
    casos.push({ id: o.id, arquivo, descricao: o.descricao, layout: "outro", degradacao: o.deg, formato: o.formato, tipo_esperado: "outro", campos: null, inconsistencias_esperadas: [], pii: o.pii });
  }

  // Ilegíveis
  for (const l of ["L1_rotulos", "L3_empilhado"] as Layout[]) {
    await add(novaNotif("autuacao"), l, "ilegivel", "jpg", `Foto ilegível ${l}`, [], "ilegivel");
  }

  writeFileSync(path.join(DIR, "gabarito.json"), JSON.stringify({ hoje: HOJE_EVAL, gerado_por: "eval/gerador/gerar.ts", casos }, null, 2));
  console.log(`${casos.length} casos gerados em ${DIR}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

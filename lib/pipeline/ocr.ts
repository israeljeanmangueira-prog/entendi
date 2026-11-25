import path from "node:path";
import { createRequire } from "node:module";
import type { TipoArquivo } from "./ingest";

/**
 * ocr_extract: obtém o texto LOCALMENTE (nenhum byte do documento sai do servidor nesta etapa).
 *  - imagem: pré-processamento com sharp + tesseract.js (modelo "por" instalado em node_modules).
 *    Se a confiança da 1ª leitura for baixa, tenta variantes (mediana + binarização, rotações de
 *    180/90/270 graus) dentro de um orçamento de tempo e fica com a de maior confiança.
 *  - PDF com camada de texto: extração direta (unpdf)
 *  - PDF escaneado: renderiza as páginas e passa pelo tesseract
 */

export interface LinhaOCR {
  texto: string;
  confianca: number; // 0..1
  bbox: { x0: number; y0: number; x1: number; y1: number } | null;
}

export interface ResultadoOCR {
  texto: string;
  /** confiança média 0..1 (PDF com camada de texto = 1) */
  confianca: number;
  metodo: "tesseract" | "pdf_texto" | "pdf_tesseract";
  linhas: LinhaOCR[];
  /** Variante de pré-processamento que venceu (ex.: "padrao", "binarizada", "rot180"). */
  variante?: string;
}

export interface OpcoesPreprocessamento {
  /** rotação extra, em graus, depois da orientação EXIF */
  rotacao?: 0 | 90 | 180 | 270;
  /** filtro de mediana (tira pontos de ruído) + limiar preto/branco */
  binarizar?: boolean;
}

const VARIANTES: { nome: string; op: OpcoesPreprocessamento }[] = [
  { nome: "binarizada", op: { binarizar: true } },
  { nome: "rot180", op: { rotacao: 180 } },
  { nome: "rot90", op: { rotacao: 90 } },
  { nome: "rot270", op: { rotacao: 270 } },
];
/** Acima disso a 1ª leitura é aceita sem tentar variantes. */
const CONFIANCA_BOA = 0.7;
/** Tempo total para tentar variantes (a 1ª leitura não conta). */
const ORCAMENTO_VARIANTES_MS = Number(process.env.ENTENDI_OCR_ORCAMENTO_MS ?? 60_000);

const MAX_PAGINAS_PDF = 4;

function caminhoModelo(): string {
  const req = createRequire(path.join(process.cwd(), "package.json"));
  const pkg = req.resolve("@tesseract.js-data/por/package.json");
  return path.join(path.dirname(pkg), "4.0.0_best_int");
}

let workerPromise: Promise<import("tesseract.js").Worker> | null = null;

async function obterWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import("tesseract.js");
      const w = await createWorker("por", 1, {
        langPath: caminhoModelo(),
        cacheMethod: "none",
        gzip: true,
        logger: () => {},
        errorHandler: () => {},
      });
      return w;
    })().catch((e) => {
      workerPromise = null;
      throw e;
    });
  }
  return workerPromise;
}

/** Fila simples: o worker do tesseract processa uma imagem por vez. */
let fila: Promise<unknown> = Promise.resolve();
function emFila<T>(f: () => Promise<T>): Promise<T> {
  const p = fila.then(f, f);
  fila = p.catch(() => undefined);
  return p;
}

export async function preprocessar(bytes: Uint8Array, op: OpcoesPreprocessamento = {}): Promise<Uint8Array> {
  const sharp = (await import("sharp")).default;
  // 1º: aplica a orientação EXIF (fotos de celular) e a rotação pedida
  const girada = await sharp(Buffer.from(bytes), { failOn: "none" }).rotate().rotate(op.rotacao ?? 0).png().toBuffer();
  const img = sharp(girada);
  const meta = await img.metadata();
  const largura = meta.width ?? 0;
  const alvo = largura < 1400 ? 2000 : Math.min(largura, 2600);
  let p = img.resize({ width: alvo, withoutEnlargement: false }).grayscale().normalize();
  if (op.binarizar) p = p.median(3).threshold(150);
  return new Uint8Array(await p.png().toBuffer());
}

/** Tempo máximo de OCR por imagem. Imagens só com ruído podem travar o tesseract por minutos. */
const TIMEOUT_OCR_MS = Number(process.env.ENTENDI_OCR_TIMEOUT_MS ?? 45_000);

export class ErroOCRTempo extends Error {}

async function reconhecerComTempo(proc: Uint8Array) {
  const worker = await obterWorker();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tempo = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new ErroOCRTempo("tempo de OCR esgotado")), TIMEOUT_OCR_MS);
  });
  try {
    return await Promise.race([worker.recognize(Buffer.from(proc), {}, { blocks: true, text: true }), tempo]);
  } catch (e) {
    if (e instanceof ErroOCRTempo) {
      // o worker continua ocupado: descarta e cria outro na próxima chamada
      workerPromise = null;
      worker.terminate().catch(() => undefined);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export async function ocrImagem(bytes: Uint8Array): Promise<ResultadoOCR> {
  let melhor = await ocrVariante(bytes, {}, "padrao");
  if (melhor.confianca >= CONFIANCA_BOA) return melhor;
  const t0 = Date.now();
  for (const v of VARIANTES) {
    if (Date.now() - t0 > ORCAMENTO_VARIANTES_MS) break;
    let r: ResultadoOCR;
    try {
      r = await ocrVariante(bytes, v.op, v.nome);
    } catch (e) {
      if (e instanceof ErroOCRTempo) continue;
      throw e;
    }
    if (r.confianca > melhor.confianca) melhor = r;
    if (melhor.confianca >= CONFIANCA_BOA) break;
  }
  return melhor;
}

async function ocrVariante(bytes: Uint8Array, op: OpcoesPreprocessamento, nome: string): Promise<ResultadoOCR> {
  const proc = await preprocessar(bytes, op);
  const { data } = await emFila(() => reconhecerComTempo(proc));
  const linhas: LinhaOCR[] = [];
  for (const b of data.blocks ?? []) {
    for (const p of b.paragraphs) {
      for (const l of p.lines) {
        const t = l.text.replace(/\s+$/, "");
        if (t.trim()) linhas.push({ texto: t, confianca: l.confidence / 100, bbox: l.bbox });
      }
    }
  }
  const texto = linhas.length ? linhas.map((l) => l.texto).join("\n") : data.text;
  return {
    texto,
    confianca: (data.confidence ?? 0) / 100,
    metodo: "tesseract",
    linhas,
    variante: nome,
  };
}

export async function ocrPdf(bytes: Uint8Array): Promise<ResultadoOCR> {
  const { getDocumentProxy, extractText, renderPageAsImage } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: false });
  const paginas = (text as string[]).slice(0, MAX_PAGINAS_PDF);
  const juntado = paginas.join("\n").trim();
  if (juntado.replace(/\s/g, "").length >= 80) {
    return {
      texto: juntado,
      confianca: 1,
      metodo: "pdf_texto",
      linhas: juntado.split("\n").map((t) => ({ texto: t, confianca: 1, bbox: null })),
    };
  }
  // PDF escaneado: renderiza e faz OCR
  const partes: ResultadoOCR[] = [];
  const total = Math.min(pdf.numPages, MAX_PAGINAS_PDF);
  for (let p = 1; p <= total; p++) {
    const png = await renderPageAsImage(pdf, p, { canvasImport: () => import("@napi-rs/canvas"), scale: 2.5 });
    partes.push(await ocrImagem(png as Uint8Array));
  }
  const conf = partes.length ? partes.reduce((a, r) => a + r.confianca, 0) / partes.length : 0;
  return {
    texto: partes.map((r) => r.texto).join("\n"),
    confianca: conf,
    metodo: "pdf_tesseract",
    linhas: partes.flatMap((r) => r.linhas),
  };
}

export async function extrairTexto(tipo: TipoArquivo, bytes: Uint8Array): Promise<ResultadoOCR> {
  return tipo === "pdf" ? ocrPdf(bytes) : ocrImagem(bytes);
}


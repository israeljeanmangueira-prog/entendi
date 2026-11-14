import path from "node:path";
import { createRequire } from "node:module";
import type { TipoArquivo } from "./ingest";

/**
 * ocr_extract: obtém o texto LOCALMENTE (nenhum byte do documento sai do servidor nesta etapa).
 *  - imagem: pré-processamento com sharp + tesseract.js (modelo "por" instalado em node_modules)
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
  /** imagem pré-processada (só para o modo "imagem mascarada"; descartada depois) */
  imagemProcessada?: Uint8Array;
}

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

export async function preprocessar(bytes: Uint8Array): Promise<Uint8Array> {
  const sharp = (await import("sharp")).default;
  const img = sharp(Buffer.from(bytes), { failOn: "none" }).rotate(); // aplica orientação EXIF
  const meta = await img.metadata();
  const largura = meta.width ?? 0;
  const alvo = largura < 1400 ? 2000 : Math.min(largura, 2600);
  const out = await img.resize({ width: alvo, withoutEnlargement: false }).grayscale().normalize().png().toBuffer();
  return new Uint8Array(out);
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

export async function ocrImagem(bytes: Uint8Array, manterImagem = false): Promise<ResultadoOCR> {
  const proc = await preprocessar(bytes);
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
    imagemProcessada: manterImagem ? proc : undefined,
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

export async function extrairTexto(tipo: TipoArquivo, bytes: Uint8Array, manterImagem = false): Promise<ResultadoOCR> {
  return tipo === "pdf" ? ocrPdf(bytes) : ocrImagem(bytes, manterImagem);
}

/**
 * Modo C (opcional, VISION_MODE=redacted_image): cobre com tarja preta as linhas que a redação alterou.
 * Se o OCR não "enxergou" um dado, a tarja não cobre e o dado vaza: por isso é desligado por padrão.
 */
export async function tarjarImagem(
  imagem: Uint8Array,
  linhas: LinhaOCR[],
  linhaFoiAlterada: (i: number) => boolean,
): Promise<Uint8Array> {
  const sharp = (await import("sharp")).default;
  const rects = linhas
    .map((l, i) => ({ l, i }))
    .filter(({ l, i }) => l.bbox && linhaFoiAlterada(i))
    .map(({ l }) => {
      const b = l.bbox!;
      const pad = 6;
      const w = Math.max(1, b.x1 - b.x0 + 2 * pad);
      const h = Math.max(1, b.y1 - b.y0 + 2 * pad);
      return {
        input: { create: { width: w, height: h, channels: 3 as const, background: "#000" } },
        left: Math.max(0, b.x0 - pad),
        top: Math.max(0, b.y0 - pad),
      };
    });
  const out = await sharp(Buffer.from(imagem)).composite(rects).png().toBuffer();
  return new Uint8Array(out);
}

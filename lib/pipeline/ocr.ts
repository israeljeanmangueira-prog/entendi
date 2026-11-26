import path from "node:path";
import { createRequire } from "node:module";
import { config } from "@/lib/config";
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
  metodo: "tesseract" | "pdf_texto" | "pdf_tesseract" | "nenhum";
  linhas: LinhaOCR[];
  /** Variante de pré-processamento que venceu (ex.: "padrao", "binarizada", "rot180"). */
  variante?: string;
}

export interface OpcoesPreprocessamento {
  /** rotação extra, em graus, depois da orientação EXIF */
  rotacao?: 0 | 90 | 180 | 270;
  /**
   * global: mediana (tira pontos de ruído) + limiar fixo — melhor nas fotos dos casos sintéticos.
   * adaptativa: limiar local (Bradley-Roth), aguenta sombra; só como última tentativa, porque nas fotos
   * sintéticas o tesseract dá confiança MAIOR a ela mesmo lendo pior (medido em 2026-11-25).
   */
  binarizar?: "global" | "adaptativa";
  /** corrige inclinação leve (até ±6°), estimada pela projeção das linhas de texto */
  endireitar?: boolean;
  /** largura final em px (padrão: ~2000 para o OCR completo) */
  largura?: number;
}

const VARIANTES: { nome: string; op: OpcoesPreprocessamento }[] = [
  { nome: "binarizada", op: { binarizar: "global" } },
  { nome: "rot180", op: { rotacao: 180 } },
  { nome: "rot90", op: { rotacao: 90 } },
  { nome: "rot270", op: { rotacao: 270 } },
];
/** Acima disso a 1ª leitura é aceita sem tentar variantes. */
const CONFIANCA_BOA = 0.7;
/** Tempo total para tentar variantes (a 1ª leitura não conta). */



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
  let girada = await sharp(Buffer.from(bytes), { failOn: "none" }).rotate().rotate(op.rotacao ?? 0).png().toBuffer();
  if (op.endireitar) {
    const angulo = await estimarInclinacao(girada);
    if (Math.abs(angulo) >= 0.5) {
      girada = await sharp(girada).rotate(angulo, { background: { r: 255, g: 255, b: 255 } }).png().toBuffer();
    }
  }
  const img = sharp(girada);
  const meta = await img.metadata();
  const largura = meta.width ?? 0;
  const alvo = op.largura ?? (largura < 1400 ? 2000 : Math.min(largura, 2600));
  const p = img.resize({ width: alvo, withoutEnlargement: false }).grayscale().normalize();
  if (!op.binarizar) return new Uint8Array(await p.png().toBuffer());
  if (op.binarizar === "global") return new Uint8Array(await p.median(3).threshold(150).png().toBuffer());
  const { data, info } = await p.median(3).raw().toBuffer({ resolveWithObject: true });
  const bin = binarizarAdaptativo(data, info.width, info.height);
  return new Uint8Array(await sharp(bin, { raw: { width: info.width, height: info.height, channels: 1 } }).png().toBuffer());
}

/**
 * Binarização adaptativa (Bradley-Roth, imagem integral): cada pixel é comparado com a média da
 * vizinhança (janela de ~1/16 da largura). Aguenta sombra e iluminação desigual, onde um limiar
 * global apaga ou escurece metade da folha. O(n), sem dependência nova.
 */
export function binarizarAdaptativo(cinza: Uint8Array, w: number, h: number, sensibilidade = 0.15): Buffer {
  const integral = new Uint32Array((w + 1) * (h + 1));
  for (let y = 1; y <= h; y++) {
    let somaLinha = 0;
    for (let x = 1; x <= w; x++) {
      somaLinha += cinza[(y - 1) * w + (x - 1)];
      integral[y * (w + 1) + x] = integral[(y - 1) * (w + 1) + x] + somaLinha;
    }
  }
  const meia = Math.max(4, Math.floor(w / 32));
  const out = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - meia);
    const y1 = Math.min(h, y + meia + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - meia);
      const x1 = Math.min(w, x + meia + 1);
      const area = (x1 - x0) * (y1 - y0);
      const soma = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      out[y * w + x] = cinza[y * w + x] * area <= soma * (1 - sensibilidade) ? 0 : 255;
    }
  }
  return out;
}

/**
 * Estima a inclinação do texto (graus) pela projeção horizontal: com o ângulo certo, as linhas de
 * texto ficam horizontais e a soma de pixels escuros por linha da imagem varia ao máximo.
 * Trabalha numa cópia pequena (800 px); custo de poucas centenas de ms.
 */
export async function estimarInclinacao(png: Uint8Array | Buffer, maxGraus = 6, passo = 0.5): Promise<number> {
  const sharp = (await import("sharp")).default;
  const base = await sharp(Buffer.from(png)).resize({ width: 800 }).grayscale().normalize().threshold(160).png().toBuffer();
  let melhor = 0;
  let melhorScore = -1;
  for (let a = -maxGraus; a <= maxGraus + 1e-9; a += passo) {
    const { data, info } = await sharp(base).rotate(a, { background: { r: 255, g: 255, b: 255 } }).greyscale().raw().toBuffer({ resolveWithObject: true });
    const linhas = new Float64Array(info.height);
    for (let y = 0; y < info.height; y++) {
      let escuros = 0;
      for (let x = 0; x < info.width; x++) if (data[y * info.width + x] < 128) escuros++;
      linhas[y] = escuros;
    }
    let media = 0;
    for (const v of linhas) media += v;
    media /= linhas.length;
    let variancia = 0;
    for (const v of linhas) variancia += (v - media) ** 2;
    // preferência leve pelo 0°: só gira se ficar claramente melhor
    const score = variancia * (a === 0 ? 1.02 : 1);
    if (score > melhorScore) {
      melhorScore = score;
      melhor = a;
    }
  }
  return melhor;
}

/** Leitura que passou de OCR_STEP_TIMEOUT_MS (imagens só com ruído podem travar o tesseract por minutos). */
export class ErroOCRTempo extends Error {}

async function reconhecerComTempo(proc: Uint8Array, limiteMs: number = config().OCR_STEP_TIMEOUT_MS) {
  const worker = await obterWorker();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tempo = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new ErroOCRTempo("tempo de OCR esgotado")), Math.max(1, limiteMs));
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

export interface Sondagem {
  confianca: number;
  letras: number;
  ms: number;
  tempoEsgotado: boolean;
}

/**
 * Sondagem rápida em resolução reduzida, ANTES da leitura completa. Serve para recusar em segundos
 * o que é ilegível (o OCR completo de uma imagem só com ruído pode levar dezenas de segundos).
 */
export async function sondar(bytes: Uint8Array, limiteMs: number, largura = 1000): Promise<Sondagem> {
  const t0 = Date.now();
  const proc = await preprocessar(bytes, { largura });
  try {
    const { data } = await emFila(() => reconhecerComTempo(proc, limiteMs));
    const letras = (data.text ?? "").replace(/[^A-Za-zÀ-ú]/g, "").length;
    return { confianca: (data.confidence ?? 0) / 100, letras, ms: Date.now() - t0, tempoEsgotado: false };
  } catch (e) {
    if (e instanceof ErroOCRTempo) return { confianca: 0, letras: 0, ms: Date.now() - t0, tempoEsgotado: true };
    throw e;
  }
}

/** A sondagem indicou documento ilegível: recusar já, pedindo outra foto. */
export class ErroOCRIlegivel extends Error {}

/** Tempo restante até o prazo final (Infinity sem prazo). */
const restante = (prazoFinal?: number) => (prazoFinal === undefined ? Infinity : prazoFinal - Date.now());

export async function ocrImagem(bytes: Uint8Array, prazoFinal?: number): Promise<ResultadoOCR> {
  const cfg = config();
  // 1) sondagem rápida em resolução reduzida: ilegível é recusado em segundos
  const s = await sondar(bytes, Math.min(cfg.OCR_PROBE_TIMEOUT_MS, restante(prazoFinal)), cfg.OCR_PROBE_WIDTH);
  if (s.tempoEsgotado || s.confianca < cfg.OCR_MIN_CONFIDENCE) throw new ErroOCRIlegivel("sondagem abaixo do mínimo");
  // 2) leitura completa, com correção de inclinação
  const limite = () => Math.min(cfg.OCR_STEP_TIMEOUT_MS, restante(prazoFinal));
  if (limite() <= 0) throw new ErroOCRTempo("orçamento de tempo esgotado");
  let melhor = await ocrVariante(bytes, { endireitar: true }, "padrao", limite());
  if (melhor.confianca >= CONFIANCA_BOA) return melhor;
  // 3) variantes, dentro do orçamento das variantes E do orçamento do documento
  const t0 = Date.now();
  for (const v of VARIANTES) {
    if (Date.now() - t0 > cfg.OCR_VARIANTS_BUDGET_MS || limite() <= 1000) break;
    let r: ResultadoOCR;
    try {
      r = await ocrVariante(bytes, v.op, v.nome, limite());
    } catch (e) {
      if (e instanceof ErroOCRTempo) continue;
      throw e;
    }
    if (r.confianca > melhor.confianca) melhor = r;
    if (melhor.confianca >= CONFIANCA_BOA) break;
  }
  return melhor;
}

async function ocrVariante(bytes: Uint8Array, op: OpcoesPreprocessamento, nome: string, limiteMs?: number): Promise<ResultadoOCR> {
  const proc = await preprocessar(bytes, op);
  const { data } = await emFila(() => reconhecerComTempo(proc, limiteMs));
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

export async function ocrPdf(bytes: Uint8Array, prazoFinal?: number): Promise<ResultadoOCR> {
  const { getDocumentProxy, extractText, renderPageAsImage } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: false });
  const paginas = (text as string[]).slice(0, config().MAX_PAGES);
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
  const total = Math.min(pdf.numPages, config().MAX_PAGES);
  for (let p = 1; p <= total; p++) {
    const png = await renderPageAsImage(pdf, p, { canvasImport: () => import("@napi-rs/canvas"), scale: 2.5 });
    partes.push(await ocrImagem(png as Uint8Array, prazoFinal));
  }
  const conf = partes.length ? partes.reduce((a, r) => a + r.confianca, 0) / partes.length : 0;
  return {
    texto: partes.map((r) => r.texto).join("\n"),
    confianca: conf,
    metodo: "pdf_tesseract",
    linhas: partes.flatMap((r) => r.linhas),
  };
}

export async function extrairTexto(tipo: TipoArquivo, bytes: Uint8Array, prazoFinal?: number): Promise<ResultadoOCR> {
  return tipo === "pdf" ? ocrPdf(bytes, prazoFinal) : ocrImagem(bytes, prazoFinal);
}


/**
 * Leitura de código de barras e de linha digitável, LOCAL (nada sai do servidor).
 *  - imagem/PDF: zxing-wasm (ITF "2 de 5 intercalado", padrão BCB/FEBRABAN; e QR Code).
 *    O binário .wasm é lido de node_modules: a biblioteca, por padrão, baixaria de uma CDN — proibido aqui.
 *  - texto do OCR: sequências de 44, 47 ou 48 dígitos (com pontos, espaços e hífens).
 * Roda ANTES da redação: a linha digitável não vai para o LLM (os plugins VERDES não usam LLM).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { ehDecodificado, validarCodigo, type ResultadoCodigo } from "@/lib/documentos/febraban";
import type { TipoArquivo } from "./ingest";

export interface CodigoEncontrado {
  /** de onde veio: barras lidas da imagem, linha digitável no texto, ou digitada pelo usuário */
  fonte: "imagem" | "texto" | "usuario";
  digitos: string;
  resultado: ResultadoCodigo;
}

export interface LeituraCodigos {
  codigos: CodigoEncontrado[];
  /** a imagem tem um QR Code no padrão Pix (BR Code); só a presença é informada */
  temPix: boolean;
}

let preparado: Promise<typeof import("zxing-wasm/full")> | null = null;

async function zxing() {
  preparado ??= (async () => {
    const mod = await import("zxing-wasm/full");
    const req = createRequire(path.join(process.cwd(), "package.json"));
    const wasmBinary = readFileSync(req.resolve("zxing-wasm/full/zxing_full.wasm"));
    // wasmBinary local: impede a busca do .wasm na CDN (sem rede em tempo de execução)
    await mod.prepareZXingModule({ overrides: { wasmBinary: wasmBinary.buffer.slice(wasmBinary.byteOffset, wasmBinary.byteOffset + wasmBinary.byteLength) as ArrayBuffer }, fireImmediately: true });
    return mod;
  })();
  return preparado;
}

const PIX_GUI = /br\.gov\.bcb\.pix/i;

async function lerImagem(png: Uint8Array): Promise<{ textos: string[]; pix: boolean }> {
  const { readBarcodes } = await zxing();
  const r = await readBarcodes(png, { formats: ["ITF", "QRCode"], tryHarder: true, tryRotate: true, maxNumberOfSymbols: 4 });
  return {
    textos: r.filter((x) => x.format === "ITF" && /^\d{44}$/.test(x.text)).map((x) => x.text),
    pix: r.some((x) => x.format === "QRCode" && x.text.startsWith("000201") && PIX_GUI.test(x.text)),
  };
}

/** Lê códigos de barras da imagem (ou da 1ª página do PDF). Falha de leitura = lista vazia, nunca erro. */
export async function lerCodigosDaImagem(tipo: TipoArquivo, bytes: Uint8Array, hoje: string, limiteMs = 4000): Promise<LeituraCodigos> {
  const trabalho = (async () => {
    let imagens: Uint8Array[] = [bytes];
    if (tipo === "pdf") {
      const { getDocumentProxy, renderPageAsImage } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      imagens = [];
      for (let p = 1; p <= Math.min(pdf.numPages, 2); p++) {
        imagens.push(new Uint8Array(await renderPageAsImage(pdf, p, { canvasImport: () => import("@napi-rs/canvas"), scale: 2.5 })));
      }
    }
    const codigos: CodigoEncontrado[] = [];
    let pix = false;
    for (const img of imagens) {
      const r = await lerImagem(img);
      pix ||= r.pix;
      for (const t of r.textos) if (!codigos.some((c) => c.digitos === t)) codigos.push({ fonte: "imagem", digitos: t, resultado: validarCodigo(t, hoje) });
    }
    return { codigos, temPix: pix };
  })();
  const vazio: LeituraCodigos = { codigos: [], temPix: false };
  try {
    return await Promise.race([trabalho, new Promise<LeituraCodigos>((ok) => setTimeout(() => ok(vazio), limiteMs).unref?.())]);
  } catch {
    return vazio;
  }
}

/** Trocas comuns do OCR dentro de sequências numéricas. */
const corrigirOCR = (s: string) => s.replace(/[Oo]/g, "0").replace(/[Il|]/g, "1");

/**
 * Procura linhas digitáveis (47 ou 48 dígitos) ou códigos de barras impressos (44) no texto do OCR.
 * Tenta cada linha e pares de linhas vizinhas (a linha digitável às vezes quebra). Válidos primeiro.
 */
export function codigosNoTexto(texto: string, hoje: string): CodigoEncontrado[] {
  const linhas = texto.split("\n");
  const blocos = [...linhas, ...linhas.slice(0, -1).map((l, i) => `${l} ${linhas[i + 1]}`)];
  const achados = new Map<string, CodigoEncontrado>();
  for (const b of blocos) {
    for (const m of b.matchAll(/[\dOoIl|][\dOoIl| .\-]{38,90}[\dOoIl|]/g)) {
      const digitos = corrigirOCR(m[0]).replace(/\D/g, "");
      // a sequência só vale se for quase toda de dígitos (evita juntar palavras com "o" e "l")
      if (m[0].replace(/[\d .\-]/g, "").length > 3) continue;
      if (![44, 47, 48].includes(digitos.length) || achados.has(digitos)) continue;
      achados.set(digitos, { fonte: "texto", digitos, resultado: validarCodigo(digitos, hoje) });
    }
  }
  return [...achados.values()].sort((a, b) => Number(b.resultado.valido) - Number(a.resultado.valido));
}

/** Melhor código: válido da imagem > válido do texto > qualquer decodificável > null. */
export function melhorCodigo(codigos: CodigoEncontrado[]): CodigoEncontrado | null {
  const ordem = (c: CodigoEncontrado) => (c.resultado.valido ? 0 : 2) + (c.fonte === "texto" ? 1 : 0) + (ehDecodificado(c.resultado) ? 0 : 4);
  return [...codigos].sort((a, b) => ordem(a) - ordem(b))[0] ?? null;
}

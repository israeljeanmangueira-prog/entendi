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
  /** tipo pelo FORMATO impresso (pontos = boleto; blocos de 11 com hífen = arrecadação), quando houver */
  formato?: "boleto" | "arrecadacao";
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
  const opcoes = { formats: ["ITF", "QRCode"] as ("ITF" | "QRCode")[], tryHarder: true, tryRotate: true, maxNumberOfSymbols: 4 };
  let r = await readBarcodes(png, opcoes);
  const itf = (xs: typeof r) => xs.filter((x) => x.format === "ITF" && /^\d{44}$/.test(x.text)).map((x) => x.text);
  if (itf(r).length === 0) {
    // 2ª tentativa: em foto de celular as barras ficam finas demais; ampliar em tons de cinza ajuda o leitor
    const sharp = (await import("sharp")).default;
    const ampliada = await sharp(png).greyscale().resize({ width: 2400 }).normalise().png().toBuffer();
    r = [...r, ...(await readBarcodes(new Uint8Array(ampliada), opcoes))];
  }
  return {
    textos: [...new Set(itf(r))],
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
  const formatoDe = (bruto: string): CodigoEncontrado["formato"] =>
    /\d{5}\.\d{5}/.test(bruto) ? "boleto" : (bruto.match(/\d{9,12}-\d/g) ?? []).length >= 2 ? "arrecadacao" : undefined;
  for (const b of blocos) {
    for (const m of b.matchAll(/[\dOoIl|][\dOoIl| .\-]{38,120}[\dOoIl|]/g)) {
      // a sequência só vale se for quase toda de dígitos (evita juntar palavras com "o" e "l")
      if (m[0].replace(/[\d .\-]/g, "").length > 4) continue;
      const partes = corrigirOCR(m[0]).split(/\s+/).filter((p) => /\d/.test(p));
      // janelas de partes consecutivas: o código do banco ("001-9") ou outro número colado não atrapalha
      for (let i = 0; i < partes.length; i++) {
        let acc = "";
        for (let j = i; j < partes.length; j++) {
          acc += partes[j];
          const digitos = acc.replace(/\D/g, "");
          if (digitos.length > 50) break;
          if (achados.has(digitos)) continue;
          const formato = formatoDe(partes.slice(i, j + 1).join(" "));
          if ([44, 47, 48].includes(digitos.length)) {
            achados.set(digitos, { fonte: "texto", digitos, formato, resultado: validarCodigo(digitos, hoje) });
          } else if (formato === "arrecadacao" && j - i >= 3 && digitos.length >= 46 && digitos.length <= 50) {
            // arrecadação impressa em 4 blocos, com dígito a menos/a mais (OCR): o plugin de guia aponta o tamanho
            achados.set(digitos, { fonte: "texto", digitos, formato, resultado: { valido: false, erros: [{ codigo: "tamanho_invalido", esperado: "48", obtido: digitos.length }] } });
          }
        }
      }
    }
  }
  // um código válido torna as leituras parciais (substrings dele) irrelevantes
  return [...achados.values()].sort((a, b) => Number(b.resultado.valido) - Number(a.resultado.valido));
}

/** boleto (47 dígitos ou código que não começa com 8) ou arrecadação (48, ou código com 8); o formato impresso decide leituras inválidas */
export function tipoDoCodigo(c: CodigoEncontrado): "boleto" | "arrecadacao" {
  if (c.formato && !c.resultado.valido) return c.formato;
  if (ehDecodificado(c.resultado)) return c.resultado.tipo === "boleto" ? "boleto" : "arrecadacao";
  return c.digitos.length === 48 || (c.digitos.length === 44 && c.digitos[0] === "8") ? "arrecadacao" : "boleto";
}

/** Melhor código: válido da imagem > válido do texto > qualquer decodificável > null. */
export function melhorCodigo(codigos: CodigoEncontrado[]): CodigoEncontrado | null {
  const ordem = (c: CodigoEncontrado) => (c.resultado.valido ? 0 : 2) + (c.fonte === "texto" ? 1 : 0) + (ehDecodificado(c.resultado) ? 0 : 4);
  return [...codigos].sort((a, b) => ordem(a) - ordem(b))[0] ?? null;
}

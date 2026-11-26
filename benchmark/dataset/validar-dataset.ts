/**
 * Confere o gabarito contra os próprios arquivos, com as especificações independentes (não usa o código do app).
 * Uso: npx tsx benchmark/dataset/validar-dataset.ts
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/full";
import { dvBoleto, dvChaveNFe, dvsCNPJ, mod10, mod11Arrecadacao } from "../lib/especificacoes";
import { lerCSV } from "../lib/csv";

const ARQ = path.join("benchmark", "dataset", "arquivos");
const linhaBoletoValida = (l: string) =>
  l.length === 47 &&
  mod10(l.slice(0, 9)) === +l[9] &&
  mod10(l.slice(10, 20)) === +l[20] &&
  mod10(l.slice(21, 31)) === +l[31] &&
  (() => {
    const c = l.slice(0, 4) + l[32] + l.slice(33) + l.slice(4, 9) + l.slice(10, 20) + l.slice(21, 31);
    return dvBoleto(c.slice(0, 4) + c.slice(5)) === +c[4];
  })();
const linhaArrecValida = (l: string) => {
  if (l.length !== 48) return false;
  const mod = l[2] === "6" || l[2] === "7" ? mod10 : mod11Arrecadacao;
  const blocos = [0, 12, 24, 36].map((i) => l.slice(i, i + 11));
  if (![0, 12, 24, 36].every((i, k) => mod(blocos[k]) === +l[i + 11])) return false;
  const c = blocos.join("");
  return mod(c.slice(0, 3) + c.slice(4)) === +c[3];
};

async function main() {
  const b = readFileSync("node_modules/zxing-wasm/dist/full/zxing_full.wasm");
  await prepareZXingModule({ overrides: { wasmBinary: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }, fireImmediately: true });
  const g = lerCSV(readFileSync(path.join("benchmark", "gabarito.csv"), "utf8"));
  const erros: string[] = [];
  let conferidos = 0;
  for (const r of g) {
    const x = JSON.parse(r.extras_json || "{}");
    const conf = (cond: boolean, msg: string) => {
      conferidos++;
      if (!cond) erros.push(`${r.id}: ${msg}`);
    };
    if (r.categoria === "A_boleto" || r.categoria === "G_guia") {
      const valida = r.categoria === "A_boleto" ? linhaBoletoValida : linhaArrecValida;
      conf(valida(x.linha_codigo), "linha do código inválida");
      conf(r.tipo_defeito === "dv_adulterado" ? !valida(x.linha_impressa) : valida(x.linha_impressa), "linha impressa não corresponde ao defeito");
      if (r.tipo_defeito === "") conf(x.linha_impressa === x.linha_codigo && x.valor_codigo === x.valor_impresso, "controle não está limpo");
      if (x.tem_codigo_de_barras && !r.arquivos.endsWith(".pdf")) {
        const lidos = await readBarcodes(new Uint8Array(readFileSync(path.join(ARQ, r.arquivos))), { formats: ["ITF"], tryHarder: true, tryRotate: true });
        conf(lidos.some((l) => l.text.length === 44), "código de barras da imagem não decodifica (só informativo para fotos)");
      }
    } else if (r.categoria === "B_nfe") {
      const xml = readFileSync(path.join(ARQ, r.arquivos), "utf8");
      const chave = /Id="NFe(\d{44})"/.exec(xml)![1];
      const cnpj = /<emit><CNPJ>(\d{14})<\/CNPJ>/.exec(xml)![1];
      const somaItens = [...xml.matchAll(/<det [^>]*>.*?<vProd>([\d.]+)<\/vProd>/g)].reduce((a, m) => a + Math.round(+m[1] * 100), 0);
      const total = Math.round(+/<ICMSTot><vProd>([\d.]+)</.exec(xml)![1] * 100);
      const emi = /<dhEmi>([\d-]+)T/.exec(xml)![1];
      const sai = /<dhSaiEnt>([\d-]+)T/.exec(xml)![1];
      const ok = { chave: dvChaveNFe(chave.slice(0, 43)) === +chave[43], cnpj: dvsCNPJ(cnpj.slice(0, 12)) === cnpj.slice(12), soma: somaItens === total, datas: sai >= emi };
      const esperado = {
        chave: r.tipo_defeito !== "chave_dv_invalido",
        cnpj: r.tipo_defeito !== "cnpj_dv_invalido",
        soma: r.tipo_defeito !== "soma_itens_diferente",
        datas: r.tipo_defeito !== "saida_antes_emissao",
      };
      for (const k of Object.keys(ok) as (keyof typeof ok)[]) conf(ok[k] === esperado[k], `NF-e ${k}: ${ok[k]} (esperado ${esperado[k]})`);
      conf(chave.slice(6, 20) === cnpj, "CNPJ da chave diferente do emitente");
    } else if (r.categoria === "D_prazos") {
      conf(typeof x.dias_corridos === "number" && typeof x.dias_uteis === "number", "gabarito D sem dias");
    }
  }
  console.log(`${g.length} documentos; ${conferidos} verificações; ${erros.length} problema(s).`);
  for (const e of erros) console.log(" -", e);
}
void main();

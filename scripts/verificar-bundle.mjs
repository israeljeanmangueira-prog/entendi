/**
 * Garante que nenhum segredo foi parar no código que vai para o NAVEGADOR (seção 13).
 * Rode depois de `next build`:  npm run seguranca:bundle
 *
 * Procura em .next/static (o que o navegador baixa):
 *  - nomes de variáveis secretas (GEMINI_API_KEY, ANTHROPIC_API_KEY, LEGAL_APPROVED...)
 *  - formatos de chave conhecidos (Google "AIza...", Anthropic "sk-ant-...")
 *  - os VALORES das chaves do ambiente atual, se definidos (nunca os imprime)
 * Sai com código 1 se achar algo.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const raiz = path.join(process.cwd(), ".next", "static");
if (!existsSync(raiz)) {
  console.error("Não achei .next/static. Rode `next build` antes.");
  process.exit(2);
}

function* arquivos(dir) {
  for (const nome of readdirSync(dir)) {
    const p = path.join(dir, nome);
    if (statSync(p).isDirectory()) yield* arquivos(p);
    else if (/\.(js|css|html|json|map|txt)$/.test(nome)) yield p;
  }
}

const NOMES = ["GEMINI_API_KEY", "ANTHROPIC_API_KEY", "LEGAL_APPROVED", "LLM_PROVIDER_TIER"];
const FORMATOS = [/AIza[0-9A-Za-z_-]{20,}/, /sk-ant-[0-9A-Za-z_-]{10,}/];
const valores = ["GEMINI_API_KEY", "ANTHROPIC_API_KEY"].map((k) => process.env[k]).filter((v) => v && v.length >= 8);

let achados = 0;
let total = 0;
for (const arq of arquivos(raiz)) {
  total++;
  const conteudo = readFileSync(arq, "utf8");
  const rel = path.relative(process.cwd(), arq);
  const achar = (msg) => {
    achados++;
    console.error(msg);
  };
  for (const n of NOMES) if (conteudo.includes(n)) achar(`nome de variável secreta em ${rel}: ${n}`);
  for (const re of FORMATOS) if (re.test(conteudo)) achar(`formato de chave em ${rel}: ${re}`);
  for (const v of valores) if (conteudo.includes(v)) achar(`VALOR de chave do ambiente em ${rel} (não exibido)`);
}
console.log(`${total} arquivos do navegador verificados; ${valores.length} valor(es) de chave do ambiente comparados; achados: ${achados}`);
process.exit(achados ? 1 : 0);

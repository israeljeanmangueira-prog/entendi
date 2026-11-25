/**
 * Mede a redação de PII nos casos sintéticos (eval/pii/casos.ts) e grava eval/resultados/pii-sintetico.md.
 *   npm run eval:pii
 * Estruturados: a meta é zero vazamento (mascarado ou bloqueado pela segunda varredura).
 * Nome e endereço: taxa de não detectados, reportada como limitação conhecida.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { redigir } from "@/lib/pipeline/redact";
import { ESTRUTURADAS, gerarCasosPII, vazou, type Categoria } from "./pii/casos";

const casos = gerarCasosPII();
const porCat = new Map<Categoria, { total: number; mascarados: number; bloqueados: number; vazaram: string[] }>();
for (const c of casos) {
  const r = redigir(c.texto);
  const e = porCat.get(c.categoria) ?? { total: 0, mascarados: 0, bloqueados: 0, vazaram: [] };
  e.total++;
  if (!r.seguro) e.bloqueados++;
  else if (vazou(c, r.texto)) e.vazaram.push(`${c.id} (${c.descricao})`);
  else e.mascarados++;
  porCat.set(c.categoria, e);
}

const L: string[] = [];
L.push("# Redação de PII — casos sintéticos");
L.push("");
L.push(`- Data: ${new Date().toISOString().slice(0, 10)}`);
L.push(`- Casos: ${casos.length} (gerador determinístico em \`eval/pii/casos.ts\`; dados inventados)`);
L.push("- **Mascarado**: o dado virou token. **Bloqueado**: a segunda varredura achou resíduo e nada iria ao provedor (o documento usa só regras locais). **Vazou**: o dado (ou 6 dígitos seguidos dele) seguiria para o provedor.");
L.push("");
L.push("| Categoria | Tipo | Casos | Mascarados | Bloqueados | Vazaram | Taxa de vazamento |");
L.push("|---|---|---|---|---|---|---|");
for (const [cat, e] of porCat) {
  const tipo = ESTRUTURADAS.includes(cat) ? "estruturado (meta 0)" : "heurístico (limitação conhecida)";
  L.push(`| ${cat} | ${tipo} | ${e.total} | ${e.mascarados} | ${e.bloqueados} | ${e.vazaram.length} | ${((100 * e.vazaram.length) / e.total).toFixed(0)}% |`);
}
const vaz = [...porCat.entries()].flatMap(([cat, e]) => e.vazaram.map((v) => `${cat}: ${v}`));
L.push("");
L.push(vaz.length ? "## Vazamentos\n\n" + vaz.map((v) => `- ${v}`).join("\n") : "Nenhum vazamento.");
L.push("");
L.push("A redação por regex e heurística **nunca garante 0%** para nomes e endereços sem rótulo. Por isso, no plano gratuito, use só documentos sintéticos.");

const saida = path.join(process.cwd(), "eval", "resultados", "pii-sintetico.md");
mkdirSync(path.dirname(saida), { recursive: true });
writeFileSync(saida, L.join("\n") + "\n");
console.log(L.join("\n"));
const estruturadosVazaram = [...porCat.entries()].filter(([c]) => ESTRUTURADAS.includes(c)).reduce((a, [, e]) => a + e.vazaram.length, 0);
process.exit(estruturadosVazaram > 0 ? 1 : 0);

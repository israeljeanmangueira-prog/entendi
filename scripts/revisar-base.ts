/**
 * Verificação da base de conhecimento para a CI e para a revisão periódica (seção 8).
 *   npm run base:revisar            (avisa verificação mais antiga que KB_STALE_DAYS, padrão 180)
 *   npm run base:revisar -- --dias=90
 * FALHA (código 1) se: schema inválido ou id duplicado (no carregamento), fonte.url ausente em
 * entrada legal, ou vigência vencida. Verificação antiga só gera AVISO.
 */
import { hojeBrasil } from "@/lib/calendar/datas";
import { lerConfig } from "@/lib/config";
import { carregarBase, verificarBase } from "@/lib/knowledge/base";

const arg = process.argv.find((a) => a.startsWith("--dias="))?.slice(7);
const dias = arg ? Number(arg) : lerConfig().KB_STALE_DAYS;
const hoje = hojeBrasil();
const base = carregarBase();
const problemas = verificarBase(base, hoje, dias);

const usaveis = base.entradas.filter((e) => e.status === "verificado_fonte" && e.revisao_humana !== "reprovada");
console.log(`Base: ${base.entradas.length} entradas (${usaveis.length} verificadas na fonte). Hoje: ${hoje}. Limite de idade: ${dias} dias.\n`);

const lista = (t: string, xs: string[]) => {
  console.log(`${t}: ${xs.length}`);
  for (const x of xs) console.log(`  - ${x}`);
  console.log("");
};
lista("A verificar (não usadas pelo app)", base.entradas.filter((e) => e.status === "a_verificar").map((e) => `${e.id}: ${e.notas.slice(0, 110)}`));
lista("Sem revisão humana aprovada", base.entradas.filter((e) => e.status === "verificado_fonte" && e.revisao_humana !== "aprovada").map((e) => e.id));
lista("Reprovadas na revisão humana (bloqueadas)", base.entradas.filter((e) => e.revisao_humana === "reprovada").map((e) => e.id));
lista("AVISOS", problemas.filter((p) => p.gravidade === "aviso").map((p) => `${p.id}: ${p.mensagem}`));
const erros = problemas.filter((p) => p.gravidade === "erro");
lista("ERROS", erros.map((p) => `${p.id}: ${p.mensagem}`));
process.exit(erros.length ? 1 : 0);

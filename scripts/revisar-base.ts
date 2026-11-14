/**
 * Lista o que precisa de atenção na base de conhecimento.
 *   npm run base:revisar            (verificações com mais de 180 dias são "vencidas")
 *   npm run base:revisar -- --dias=90
 * Sai com código 1 se houver entrada verificada vencida (útil em CI agendado).
 */
import { carregarBase } from "@/lib/knowledge/base";
import { diferencaDias, hojeBrasil } from "@/lib/calendar/datas";

const dias = Number(process.argv.find((a) => a.startsWith("--dias="))?.slice(7) ?? 180);
const hoje = hojeBrasil();
const base = carregarBase();

const aVerificar = base.entradas.filter((e) => e.status === "a_verificar");
const semRevisao = base.entradas.filter((e) => e.status === "verificado" && e.revisao_humana === "pendente");
const vencidas = base.entradas.filter(
  (e) => e.status === "verificado" && e.data_verificacao && diferencaDias(e.data_verificacao, hoje) > dias,
);

const lista = (t: string, xs: typeof base.entradas, extra: (e: (typeof base.entradas)[number]) => string = () => "") => {
  console.log(`\n${t} (${xs.length})`);
  xs.forEach((e) => console.log(`  - ${e.id}: ${e.titulo}${extra(e)}`));
};
console.log(`Base: ${base.entradas.length} entradas. Hoje: ${hoje}. Limite de idade: ${dias} dias.`);
lista("A VERIFICAR (não usadas pelo app)", aVerificar, (e) => (e.todo ? `\n      TODO: ${e.todo.replace(/\s+/g, " ")}` : ""));
lista("VERIFICADAS, SEM REVISÃO HUMANA", semRevisao);
lista("VERIFICAÇÃO VENCIDA", vencidas, (e) => ` (verificada em ${e.data_verificacao})`);
process.exit(vencidas.length ? 1 : 0);

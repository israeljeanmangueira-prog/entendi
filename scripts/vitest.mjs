/**
 * Lançador do Vitest.
 *
 * No Windows, se o diretório de trabalho vier com a letra do drive em minúscula
 * (ex.: "c:\test", como o VS Code às vezes abre a pasta), o Vitest 5.1 carrega o
 * próprio runner duas vezes e todo teste que importa um arquivo local falha com
 * "Cannot read properties of undefined (reading 'config')".
 * Aqui só normalizamos a letra do drive e repassamos os argumentos.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";

const cwd = process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase());
const bin = path.join(cwd, "node_modules", "vitest", "vitest.mjs");
const r = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], { cwd, stdio: "inherit" });
process.exit(r.status ?? 1);

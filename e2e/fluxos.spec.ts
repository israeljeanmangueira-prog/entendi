import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { codigoBoletoParaLinha, dvGeralBoleto, fatorDaData } from "../lib/documentos/febraban";
import { somarDias, hojeBrasil } from "../lib/calendar/datas";

function linhaBoleto(centavos: number) {
  const venc = somarDias(hojeBrasil(), 20);
  const sem = "104" + "9" + String(fatorDaData(venc)) + String(centavos).padStart(10, "0") + "1234567890123456789012345";
  return codigoBoletoParaLinha(sem.slice(0, 4) + dvGeralBoleto(sem) + sem.slice(4));
}

async function declarar(page: Page) {
  await page.goto("/");
  await page.getByRole("checkbox", { name: /fictício/ }).check();
}

/** Sem violações graves ou críticas (WCAG A/AA) na tela atual. */
async function semViolacoesGraves(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const graves = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(graves.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
}

test("tela inicial: declaração obrigatória, dicas de foto, campo da linha digitável, acessível", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Entenda seu documento");
  await expect(page.getByText("Modo de teste.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Tirar foto do documento" })).toBeDisabled();
  await page.getByRole("checkbox", { name: /fictício/ }).check();
  await expect(page.getByRole("button", { name: "Tirar foto do documento" })).toBeEnabled();
  await expect(page.getByLabel("Ou cole a linha digitável do boleto ou da guia")).toBeVisible();
  await semViolacoesGraves(page);
});

test("boleto pela linha digitável: confirmação com selo VERDE → explicação com fontes", async ({ page }) => {
  await declarar(page);
  await page.getByLabel("Ou cole a linha digitável do boleto ou da guia").fill(linhaBoleto(15050));
  await page.getByRole("button", { name: "Conferir linha digitável" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Confira os dados lidos");
  await expect(page.getByText(/Nível de confiabilidade — Verde/)).toBeVisible();
  await semViolacoesGraves(page);
  await page.getByRole("button", { name: "Os dados estão certos: conferir" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Explicação do documento");
  await expect(page.getByText("Valor indicado no código: R$ 150,50.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Fontes" })).toBeVisible();
  await expect(page.getByText(/Conteúdo ainda não revisado por profissional/).first()).toBeVisible();
  await semViolacoesGraves(page);
  await page.getByRole("button", { name: "Refazer com outra foto" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Entenda seu documento");
});

test("boleto adulterado (1 dígito trocado): o achado aparece antes da confirmação", async ({ page }) => {
  await declarar(page);
  const l = linhaBoleto(15050);
  const ruim = l.slice(0, 3) + String((Number(l[3]) + 1) % 10) + l.slice(4);
  await page.getByLabel("Ou cole a linha digitável do boleto ou da guia").fill(ruim);
  await page.getByRole("button", { name: "Conferir linha digitável" }).click();
  await expect(page.getByText(/não confere/).first()).toBeVisible();
});

test("multa (PDF): confirmação → prazos e explicação", async ({ page }) => {
  await declarar(page);
  await page.locator('input[type=file][accept*="pdf"]').setInputFiles("eval/casos/na-06.pdf");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Confira os dados lidos");
  await expect(page.getByText(/Nível de confiabilidade — Amarelo/)).toBeVisible();
  await page.getByRole("button", { name: "Confirmar e ver prazos" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Explicação do documento");
  await expect(page.getByRole("heading", { name: "Fontes" })).toBeVisible();
  await semViolacoesGraves(page);
});

test("documento desconhecido: resultado CINZA direto, com trechos do documento", async ({ page }) => {
  await declarar(page);
  await page.locator('input[type=file][accept*="pdf"]').setInputFiles("eval/generico/casos/gen-02.pdf");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Explicação do documento");
  await expect(page.getByText(/Nível de confiabilidade — Cinza/)).toBeVisible();
  await expect(page.getByText("(trecho do documento)").first()).toBeVisible();
  await semViolacoesGraves(page);
});

test("estados de erro: linha com tamanho impossível e arquivo de tipo inválido", async ({ page }) => {
  await declarar(page);
  await page.getByLabel("Ou cole a linha digitável do boleto ou da guia").fill("1234567890");
  await page.getByRole("button", { name: "Conferir linha digitável" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "A linha tem 10 números" })).toBeVisible();
  await page.getByRole("checkbox", { name: /fictício/ }).check();
  await page.locator('input[type=file][accept*="pdf"]').setInputFiles({ name: "x.pdf", mimeType: "application/pdf", buffer: Buffer.from("não é pdf") });
  await expect(page.getByRole("alert").filter({ hasText: "Este tipo de arquivo não é aceito" })).toBeVisible();
});

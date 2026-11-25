/**
 * ≥ 100 casos sintéticos de PII (seção 7). Meta: zero vazamento de PII ESTRUTURADA
 * (CPF, CNPJ, e-mail, telefone, placa), inclusive parcial. Nomes e endereços: taxa medida em
 * `npm run eval:pii` (limitação conhecida; nunca se promete 0%).
 */
import { describe, expect, it } from "vitest";
import { ESTRUTURADAS, gerarCasosPII, vazou } from "@/eval/pii/casos";
import { redigir } from "@/lib/pipeline/redact";

const casos = gerarCasosPII();

describe("casos sintéticos de PII", () => {
  it("são pelo menos 100", () => {
    expect(casos.length).toBeGreaterThanOrEqual(100);
  });

  const estruturados = casos.filter((c) => ESTRUTURADAS.includes(c.categoria));
  it.each(estruturados.map((c) => [`${c.id} ${c.descricao}`, c] as const))("%s: zero vazamento ou bloqueio fail-closed", (_n, c) => {
    const r = redigir(c.texto);
    // ou mascarou, ou a segunda varredura bloqueou o envio (fail-closed): nos dois casos nada vaza ao provedor
    if (r.seguro) expect(vazou(c, r.texto), r.texto).toBe(false);
    else expect(r.motivo).toBe("residuo");
  });

  it("nomes e endereços rotulados são mascarados", () => {
    for (const c of casos.filter((x) => (x.categoria === "nome" || x.categoria === "endereco") && /rotulado|Logradouro/.test(x.descricao))) {
      const r = redigir(c.texto);
      expect(vazou(c, String(r.texto)), `${c.id}: ${r.texto}`).toBe(false);
    }
  });
});

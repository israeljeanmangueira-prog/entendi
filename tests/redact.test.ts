import { describe, expect, it } from "vitest";
import { redigir, vazamentos } from "@/lib/pipeline/redact";

describe("redação de PII", () => {
  it("mascara CPF formatado (válido ou não) e CPF sem formatação válido", () => {
    const r = redigir("documentos 529.982.247-25 e outro 111.222.333-44 e solto 52998224725");
    expect(r.texto).not.toMatch(/529|111\.222|52998224725/);
    expect(r.contagem.CPF).toBe(3);
  });
  it("mascara CNH, RENAVAM e CNPJ", () => {
    const r = redigir("Registro 72958950650 renavam 82169149859 empresa 11.222.333/0001-81");
    expect(r.texto).not.toMatch(/72958950650|82169149859|11\.222\.333/);
    expect(r.contagem.CNH).toBe(1);
    expect(r.contagem.RENAVAM).toBe(1);
    expect(r.contagem.CNPJ).toBe(1);
  });
  it("mascara placas antiga e Mercosul", () => {
    const r = redigir("Veículo ABC-1234 e BRA2E19 envolvidos");
    expect(r.texto).toBe("Veículo [PLACA] e [PLACA] envolvidos");
  });
  it("mascara nome e endereço com rótulo na mesma linha", () => {
    const r = redigir("Nome: JOÃO DA SILVA\nEndereço: Rua das Flores, 123 - Centro\nCEP 01234-567");
    expect(r.texto).not.toMatch(/JOÃO|Flores|01234/);
  });
  it("mascara valor na linha de baixo quando o rótulo está sozinho", () => {
    const r = redigir("PROPRIETÁRIO\nMARIA APARECIDA SOUZA\nDATA DA INFRAÇÃO: 01/10/2026");
    expect(r.texto).not.toMatch(/MARIA/);
    expect(r.texto).toMatch(/01\/10\/2026/);
  });
  it("não mascara o que o pipeline precisa: órgão, datas, valor, código, local", () => {
    const original =
      "Nome do órgão autuador: DETRAN-XX\nData da infração: 15/03/2026\nValor: R$ 195,23\nCódigo: 745-50\nLocal: Rod. BR-101 km 23";
    expect(redigir(original).texto).toBe(original);
  });
  it("mascara e-mail, telefone e sequências longas de dígitos", () => {
    const r = redigir("contato fulano@exemplo.com (11) 98765-4321 auto 123456789012");
    expect(r.texto).not.toMatch(/fulano|98765|123456789012/);
  });
  it("detecta vazamentos remanescentes", () => {
    expect(vazamentos("texto com ABC1D23", ["ABC-1D23", "529.982.247-25"])).toEqual(["ABC-1D23"]);
  });
  it("limitação conhecida: nome sem rótulo e sem gatilho não é mascarado", () => {
    expect(redigir("JOSÉ PEREIRA, informamos").texto).toContain("JOSÉ PEREIRA");
  });
  it("mascara rótulo com lixo de OCR antes e CPF com separadores trocados", () => {
    const r = redigir("+ 1 Nome: JOÃO HONORATO 41 E a\no priCNeS: 251 384.097:60 So\n“Endereço: Alameda Sete, 400");
    expect(r.texto).not.toMatch(/JOÃO|251|Alameda/);
  });
  it("não mascara a data do prazo em 'indicação do condutor: 21/12/2026'", () => {
    const l = "Prazo para defesa prévia e indicação do condutor: 21/12/2026";
    expect(redigir(l).texto).toBe(l);
  });
  it("mascara nome e endereço em texto corrido", () => {
    const r = redigir("Prezado(a) ANA DUARTE MOREIRA, residente em Rua das Acácias, 10 - Centro, CPF 529.982.247-25. Recebi de CARLA LACERDA, CPF");
    expect(r.texto).not.toMatch(/ANA DUARTE|Acácias|CARLA/);
  });
});

describe("redação: rótulos sem dois-pontos (layout em tabela)", () => {
  it("mascara 'Nome JOÃO' e 'Endereço Rua X', mas não 'Nome do órgão autuador'", () => {
    const r = redigir("Nome JOÃO DA SILVA\nEndereço Rua das Flores 10\nNome do órgão autuador DETRAN-XX");
    expect(r.texto).not.toMatch(/JOÃO|Flores/);
    expect(r.texto).toContain("Nome do órgão autuador DETRAN-XX");
  });
});

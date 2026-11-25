"use client";

import { useState } from "react";
import { CamposConfirmados, type Alerta, type CamposNormalizados, type NomeCampo } from "@/lib/schemas";
import { AvisoModoSimples, Botao } from "./comum";

const ROTULOS: Record<NomeCampo, { rotulo: string; ajuda?: string }> = {
  tipo_documento: { rotulo: "Tipo de notificação" },
  orgao_autuador: { rotulo: "Órgão autuador", ajuda: "Quem registrou a infração (por exemplo, DETRAN, prefeitura, PRF)." },
  data_infracao: { rotulo: "Data da infração", ajuda: "O dia em que a infração teria acontecido." },
  data_emissao: { rotulo: "Data de emissão da notificação", ajuda: "O dia em que o documento foi emitido." },
  codigo_infracao: { rotulo: "Código da infração", ajuda: "Número que identifica o tipo de infração, como 745-50." },
  descricao: { rotulo: "Descrição da infração" },
  valor: { rotulo: "Valor da multa (R$)", ajuda: "Escreva como no documento, por exemplo 195,23." },
  local: { rotulo: "Local da infração" },
  prazo_defesa: {
    rotulo: "Data limite que aparece no documento",
    ajuda: "Na autuação: prazo da defesa prévia ou da indicação do condutor. Na penalidade: prazo do recurso e vencimento.",
  },
};

const ORDEM: NomeCampo[] = ["tipo_documento", "orgao_autuador", "data_infracao", "data_emissao", "prazo_defesa", "codigo_infracao", "descricao", "valor", "local"];
const DATAS: NomeCampo[] = ["data_infracao", "data_emissao", "prazo_defesa"];

function valorInicial(nome: NomeCampo, c: CamposNormalizados): string {
  const v = c[nome].valor;
  if (v === null) return "";
  if (nome === "valor") return (Number(v) / 100).toFixed(2).replace(".", ",");
  return v;
}

export function Confirmacao({
  campos,
  alertas,
  avisoLlm,
  onConfirmar,
  onVoltar,
  ocupado,
}: {
  campos: CamposNormalizados;
  alertas: Alerta[];
  avisoLlm?: string | null;
  onConfirmar: (c: CamposConfirmados) => void;
  onVoltar: () => void;
  ocupado: boolean;
}) {
  const [valores, setValores] = useState<Record<NomeCampo, string>>(
    () => Object.fromEntries(ORDEM.map((n) => [n, valorInicial(n, campos)])) as Record<NomeCampo, string>,
  );
  const [erros, setErros] = useState<string[]>([]);
  const pendentes = ORDEM.filter((n) => campos[n].status !== "ok");

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    const nul = (s: string) => (s.trim() === "" ? null : s.trim());
    const valorTxt = nul(valores.valor);
    let valor_centavos: number | null = null;
    const errs: string[] = [];
    if (valorTxt) {
      const m = /^(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?$/.exec(valorTxt);
      if (!m) errs.push("O valor deve ser escrito como 195,23.");
      else valor_centavos = Number(m[1].replace(/\./g, "")) * 100 + Number((m[2] ?? "0").padEnd(2, "0"));
    }
    const tipo = valores.tipo_documento === "penalidade" ? "penalidade" : valores.tipo_documento === "autuacao" ? "autuacao" : null;
    if (!tipo) errs.push("Escolha o tipo de notificação.");
    const r = CamposConfirmados.safeParse({
      orgao_autuador: nul(valores.orgao_autuador),
      data_infracao: nul(valores.data_infracao),
      data_emissao: nul(valores.data_emissao),
      codigo_infracao: nul(valores.codigo_infracao),
      descricao: nul(valores.descricao),
      valor_centavos,
      local: nul(valores.local),
      prazo_defesa: nul(valores.prazo_defesa),
      tipo_documento: tipo ?? "autuacao",
    });
    if (!r.success) errs.push("Confira as datas: use o seletor de data.");
    setErros(errs);
    if (errs.length === 0 && r.success) onConfirmar(r.data);
  };

  return (
    <form onSubmit={enviar} noValidate>
      <p>
        Confira os dados que lemos no documento. <strong>Corrija o que estiver diferente do papel</strong> e deixe em branco o
        que não aparece nele. Os prazos só são calculados depois que você confirmar.
      </p>
      <AvisoModoSimples texto={avisoLlm} />
      {pendentes.length > 0 && (
        <p className="mt-3 rounded-lg border-2 border-amber-600 bg-amber-50 p-3 text-amber-950">
          {pendentes.length === 1 ? "1 campo precisa" : `${pendentes.length} campos precisam`} de atenção. Eles estão marcados abaixo.
        </p>
      )}
      {alertas.length > 0 && (
        <div className="mt-3 rounded-lg bg-slate-100 p-3">
          <p className="font-semibold">Observações sobre os dados lidos:</p>
          <ul className="mt-1 list-disc pl-6">
            {alertas.map((a) => (
              <li key={a.codigo}>{a.mensagem}</li>
            ))}
          </ul>
        </div>
      )}
      {erros.length > 0 && (
        <div role="alert" className="mt-3 rounded-lg border-2 border-red-700 bg-red-50 p-3 text-red-950">
          <ul className="list-disc pl-6">
            {erros.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-5 space-y-5">
        {ORDEM.map((nome) => {
          const c = campos[nome];
          const atencao = c.status !== "ok";
          const idAjuda = `ajuda-${nome}`;
          const idMotivo = `motivo-${nome}`;
          const descr = [ROTULOS[nome].ajuda ? idAjuda : "", atencao ? idMotivo : ""].filter(Boolean).join(" ") || undefined;
          const moldura = `rounded-lg p-3 ${atencao ? "border-2 border-amber-600 bg-amber-50" : "border border-slate-300"}`;

          if (nome === "tipo_documento") {
            return (
              <fieldset key={nome} className={moldura} aria-describedby={atencao ? idMotivo : undefined}>
                <legend className="px-1 font-semibold">{ROTULOS[nome].rotulo}</legend>
                {(["autuacao", "penalidade"] as const).map((t) => (
                  <label key={t} className="mt-2 flex min-h-11 items-center gap-3">
                    <input
                      type="radio"
                      name="tipo_documento"
                      value={t}
                      checked={valores.tipo_documento === t}
                      onChange={() => setValores((v) => ({ ...v, tipo_documento: t }))}
                      className="h-5 w-5"
                    />
                    <span>
                      {t === "autuacao" ? (
                        <>
                          <strong>Notificação de autuação</strong>: avisa que uma infração foi registrada. A multa ainda não foi aplicada.
                        </>
                      ) : (
                        <>
                          <strong>Notificação de penalidade</strong>: informa que a multa foi aplicada e traz o vencimento.
                        </>
                      )}
                    </span>
                  </label>
                ))}
                {atencao && <Motivos id={idMotivo} motivos={c.motivos} />}
              </fieldset>
            );
          }

          return (
            <div key={nome} className={moldura}>
              <label htmlFor={`campo-${nome}`} className="block font-semibold">
                {ROTULOS[nome].rotulo}
                {atencao && <span className="ml-2 rounded bg-amber-700 px-2 py-0.5 text-sm text-white">confira</span>}
              </label>
              {ROTULOS[nome].ajuda && (
                <p id={idAjuda} className="text-sm text-slate-700">
                  {ROTULOS[nome].ajuda}
                </p>
              )}
              {nome === "descricao" ? (
                <textarea
                  id={`campo-${nome}`}
                  value={valores[nome]}
                  rows={3}
                  onChange={(e) => setValores((v) => ({ ...v, [nome]: e.target.value }))}
                  aria-describedby={descr}
                  className="mt-2 w-full rounded-md border-2 border-slate-500 p-2"
                />
              ) : (
                <input
                  id={`campo-${nome}`}
                  type={DATAS.includes(nome) ? "date" : "text"}
                  inputMode={nome === "valor" ? "decimal" : undefined}
                  value={valores[nome]}
                  onChange={(e) => setValores((v) => ({ ...v, [nome]: e.target.value }))}
                  aria-describedby={descr}
                  aria-invalid={c.status === "inconsistente" || undefined}
                  className="mt-2 min-h-11 w-full rounded-md border-2 border-slate-500 p-2"
                />
              )}
              {atencao && <Motivos id={idMotivo} motivos={c.motivos} />}
              {c.trecho_origem && (
                <p className="mt-1 text-sm text-slate-700">
                  Lido no documento: <q className="font-mono">{c.trecho_origem}</q>
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <Botao type="submit" disabled={ocupado}>
          {ocupado ? "Calculando..." : "Confirmar e ver prazos"}
        </Botao>
        <Botao type="button" variante="secundario" onClick={onVoltar} disabled={ocupado}>
          Enviar outro documento
        </Botao>
      </div>
    </form>
  );
}

function Motivos({ id, motivos }: { id: string; motivos: string[] }) {
  return (
    <ul id={id} className="mt-1 list-disc pl-6 text-sm text-amber-950">
      {(motivos.length ? motivos : ["Leitura com pouca certeza. Confira com o papel."]).map((m) => (
        <li key={m}>{m}</li>
      ))}
    </ul>
  );
}

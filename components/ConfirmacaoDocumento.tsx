"use client";

import { useId, useState } from "react";
import { formatarBR } from "@/lib/calendar/datas";
import { formatarReais } from "@/lib/pipeline/validadores";
import type { CampoDocumento, ConfirmacaoDocumento as Confirmacao, RespostaAnalisar } from "@/lib/schemas";
import { AvisoModoSimples, Botao, ListaAchados, SeloRisco } from "./comum";

type Analise = Extract<RespostaAnalisar, { ok: true; fluxo: "documento" }>;

const ORIGEM: Record<CampoDocumento["fonte"], string> = {
  codigo: "calculado do código",
  texto: "lido do documento",
  llm: "lido com inteligência artificial",
  usuario: "digitado por você",
};

/** Exibição de um valor de campo (somente leitura). */
export function valorExibido(c: Pick<CampoDocumento, "formato" | "valor">): string {
  if (c.valor === null || c.valor === "") return "não encontrado";
  if (c.formato === "data") return formatarBR(c.valor);
  if (c.formato === "centavos") return formatarReais(Number(c.valor));
  if (c.formato === "digitos" && c.valor.length > 12) return c.valor.replace(/(\d{5})(?=\d)/g, "$1 ");
  return c.valor;
}

function valorInicial(c: CampoDocumento): string {
  if (c.valor === null) return "";
  if (c.formato === "centavos") return (Number(c.valor) / 100).toFixed(2).replace(".", ",");
  return c.valor;
}

/** "1.234,56" ou "1234,56" → centavos; null se vazio; undefined se inválido */
function centavos(txt: string): string | null | undefined {
  const t = txt.trim();
  if (!t) return null;
  const m = /^(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?$/.exec(t);
  if (!m) return undefined;
  return String(Number(m[1].replace(/\./g, "")) * 100 + Number((m[2] ?? "0").padEnd(2, "0")));
}

export function ConfirmacaoDocumento({
  analise,
  onConfirmar,
  onVoltar,
  ocupado,
}: {
  analise: Analise;
  onConfirmar: (c: Confirmacao) => void;
  onVoltar: () => void;
  ocupado: boolean;
}) {
  const entradas = Object.entries(analise.campos);
  const editaveis = entradas.filter(([, c]) => c.editavel);
  const fixos = entradas.filter(([, c]) => !c.editavel);
  const [valores, setValores] = useState<Record<string, string>>(() => Object.fromEntries(editaveis.map(([k, c]) => [k, valorInicial(c)])));
  const [erros, setErros] = useState<string[]>([]);
  const idErros = useId();

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    const campos: Record<string, string | null> = {};
    const errs: string[] = [];
    for (const [k, c] of editaveis) {
      const v = (valores[k] ?? "").trim();
      if (c.formato === "centavos") {
        const r = centavos(v);
        if (r === undefined) errs.push(`${c.rotulo}: escreva como 195,23.`);
        campos[k] = r ?? null;
      } else if (c.formato === "digitos") {
        campos[k] = v.replace(/\D/g, "") || null;
      } else {
        campos[k] = v || null;
      }
    }
    setErros(errs);
    if (errs.length === 0) onConfirmar({ plugin: analise.plugin, tipo: analise.tipo, campos });
  };

  return (
    <form onSubmit={enviar} noValidate aria-describedby={erros.length ? idErros : undefined}>
      <p>
        Documento reconhecido: <strong>{analise.descricao_tipo}</strong>.
      </p>
      <SeloRisco risco={analise.risco} texto={analise.selo} />
      <AvisoModoSimples texto={analise.aviso_llm} />

      {analise.achados.length > 0 && (
        <div className="mt-4">
          <h2 className="text-lg font-bold">O que o Entendi conferiu</h2>
          <div className="mt-2">
            <ListaAchados achados={analise.achados} />
          </div>
        </div>
      )}
      {analise.tem_pix && (
        <p className="mt-3 rounded-lg border-2 border-sky-800 bg-sky-50 p-3 text-sky-950">
          Este documento também tem um QR Code Pix. O Entendi não confere o Pix: veja no aplicativo do seu banco quem vai
          receber antes de pagar.
        </p>
      )}

      {fixos.length > 0 && (
        <div className="mt-6">
          <h2 className="text-lg font-bold">Dados do código</h2>
          <dl className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-300">
            {fixos.map(([k, c]) => (
              <div key={k} className="grid gap-1 p-3 sm:grid-cols-2">
                <dt className="font-semibold">{c.rotulo}</dt>
                <dd className="break-words">
                  {valorExibido(c)}
                  {c.motivos.length > 0 && <span className="block text-sm text-slate-700">{c.motivos.join(" ")}</span>}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <h2 className="mt-6 text-lg font-bold">Confira e corrija o que foi lido</h2>
      <p className="mt-1 text-slate-800">Compare com o papel. Campos em destaque precisam de atenção.</p>
      <div className="mt-3 space-y-4">
        {editaveis.map(([k, c]) => {
          const id = `campo-${k}`;
          const atencao = c.status !== "ok";
          return (
            <div key={k} className={atencao ? "rounded-lg border-2 border-amber-700 bg-amber-50 p-3" : ""}>
              <label htmlFor={id} className="block font-semibold">
                {c.rotulo}
                <span className="ml-2 text-sm font-normal text-slate-700">({ORIGEM[c.fonte]})</span>
              </label>
              <input
                id={id}
                type={c.formato === "data" ? "date" : "text"}
                inputMode={c.formato === "digitos" || c.formato === "centavos" ? "decimal" : undefined}
                value={valores[k] ?? ""}
                onChange={(e) => setValores({ ...valores, [k]: e.target.value })}
                aria-describedby={atencao ? `${id}-motivo` : undefined}
                className="mt-1 min-h-12 w-full rounded-lg border-2 border-slate-600 bg-white px-3 py-2 text-base"
              />
              {atencao && (
                <p id={`${id}-motivo`} className="mt-1 text-sm text-amber-950">
                  {c.status === "ausente" ? "Não encontrei este dado. Se ele estiver no papel, digite aqui." : c.motivos.join(" ") || "Leitura com pouca confiança. Confira."}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {erros.length > 0 && (
        <div id={idErros} role="alert" className="mt-4 rounded-lg border-2 border-red-700 bg-red-50 p-3 text-red-950">
          <ul className="list-disc pl-6">
            {erros.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <Botao type="submit" disabled={ocupado}>
          {ocupado ? "Conferindo..." : "Os dados estão certos: conferir"}
        </Botao>
        <Botao type="button" variante="secundario" onClick={onVoltar} disabled={ocupado}>
          Refazer com outra foto
        </Botao>
      </div>
    </form>
  );
}

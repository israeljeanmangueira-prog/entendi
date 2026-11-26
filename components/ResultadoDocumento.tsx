"use client";

import { useState } from "react";
import { formatarBR } from "@/lib/calendar/datas";
import type { AfirmacaoDocumento, FonteUsada, ResultadoDocumento as R } from "@/lib/schemas";
import { AvisoModoSimples, Botao, ListaAchados, Secao, SeloRisco } from "./comum";
import { valorExibido } from "./ConfirmacaoDocumento";
import { NaoRevisado } from "./Resultado";

const ORIGEM_AFIRMACAO: Record<AfirmacaoDocumento["tipo"], string> = {
  campo: "dado do documento",
  calculo: "cálculo do Entendi",
  base: "fonte",
  trecho: "trecho do documento",
};

export function resumoDocumento(r: R): string {
  const num = new Map(r.fontes.map((f, i) => [f.id, i + 1]));
  const l: string[] = [`RESUMO — ${r.descricao_tipo.toUpperCase()} (gerado pelo Entendi; não é orientação jurídica nem contábil)`, `Gerado em ${formatarBR(r.hoje)}`, ""];
  l.push(`Confiabilidade: ${r.risco}. ${r.selo}`, "");
  if (r.achados.length) {
    l.push("O QUE FOI CONFERIDO");
    r.achados.forEach((a) => l.push(`- ${a.mensagem}`));
    l.push("");
  }
  l.push("DADOS");
  Object.values(r.campos).forEach((c) => l.push(`- ${c.rotulo}: ${valorExibido(c)}`));
  l.push("", "EXPLICAÇÃO");
  r.afirmacoes.forEach((a) => l.push(`- ${a.texto}${a.tipo === "base" ? ` [${num.get(a.ref)}]` : a.tipo === "trecho" ? ` (trecho: "${a.ref}")` : ""}`));
  l.push("", "FONTES");
  r.fontes.forEach((f, i) => l.push(`[${i + 1}] ${f.titulo}: ${f.natureza === "orientacao" ? "orientação do Entendi" : f.fonte}${f.data_verificacao ? ` (verificado em ${formatarBR(f.data_verificacao)})` : ""}`));
  return l.join("\n");
}

export function ResultadoDocumento({ r, onReiniciar }: { r: R; onReiniciar: () => void }) {
  const [copiado, setCopiado] = useState<"" | "ok" | "erro">("");
  const num = new Map(r.fontes.map((f, i) => [f.id, i + 1]));
  const porId = new Map(r.fontes.map((f) => [f.id, f]));
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(resumoDocumento(r));
      setCopiado("ok");
    } catch {
      setCopiado("erro");
    }
  };

  return (
    <div>
      <div className="nao-imprimir flex flex-col gap-3 sm:flex-row">
        <Botao type="button" onClick={copiar}>
          Copiar resumo
        </Botao>
        <Botao type="button" variante="secundario" onClick={() => window.print()}>
          Imprimir
        </Botao>
        <Botao type="button" variante="secundario" onClick={onReiniciar}>
          Refazer com outra foto
        </Botao>
      </div>
      <p role="status" className="mt-2 text-sm">
        {copiado === "ok" ? "Resumo copiado." : copiado === "erro" ? "Não consegui copiar. Selecione o texto e copie manualmente." : ""}
      </p>

      <p className="mt-4">
        Documento: <strong>{r.descricao_tipo}</strong>
      </p>
      <SeloRisco risco={r.risco} texto={r.selo} />
      <AvisoModoSimples texto={r.aviso_llm} />

      {r.achados.length > 0 && (
        <Secao titulo="O que o Entendi conferiu" id="s-achados">
          <ListaAchados achados={r.achados} />
        </Secao>
      )}

      {Object.keys(r.campos).length > 0 && (
        <Secao titulo="Dados" id="s-dados">
          <dl className="divide-y divide-slate-200 rounded-lg border border-slate-300">
            {Object.entries(r.campos).map(([k, c]) => (
              <div key={k} className="grid gap-1 p-3 sm:grid-cols-2">
                <dt className="font-semibold">{c.rotulo}</dt>
                <dd className="break-words">{valorExibido(c)}</dd>
              </div>
            ))}
          </dl>
        </Secao>
      )}

      <Secao titulo="Explicação" id="s-explicacao">
        {r.afirmacoes.length === 0 ? (
          <p>Não tenho informação verificada para explicar este documento. Procure quem o emitiu ou um profissional.</p>
        ) : (
          <ul className="list-disc space-y-3 pl-6">
            {r.afirmacoes.map((a, i) => (
              <li key={i}>
                {a.texto}{" "}
                {a.tipo === "base" ? (
                  <a href={`#fonte-${a.ref}`} className="ml-1 text-sm text-blue-800 underline" aria-label={`Fonte ${num.get(a.ref)}`}>
                    [{num.get(a.ref)}]
                  </a>
                ) : (
                  <span className="ml-1 text-sm text-slate-700">({ORIGEM_AFIRMACAO[a.tipo]})</span>
                )}
                {a.tipo === "trecho" && (
                  <blockquote className="mt-1 border-l-4 border-slate-400 pl-3 text-sm text-slate-800">
                    <span className="sr-only">Trecho do documento: </span>“{a.ref}”
                  </blockquote>
                )}
                {a.tipo === "base" && <NaoRevisado fontes={[porId.get(a.ref)].filter((f): f is FonteUsada => !!f)} />}
              </li>
            ))}
          </ul>
        )}
      </Secao>

      {r.fontes.length > 0 && (
        <Secao titulo="Fontes" id="s-fontes">
          <ol className="list-decimal space-y-2 pl-6">
            {r.fontes.map((f) => (
              <li key={f.id} id={`fonte-${f.id}`}>
                <strong>{f.titulo}</strong>
                {f.referencia && <>, {f.referencia}</>}.{" "}
                {f.natureza !== "orientacao" ? (
                  <a href={f.fonte} target="_blank" rel="noopener noreferrer" className="break-all text-blue-800 underline">
                    {f.natureza === "legal" ? "Texto oficial" : "Especificação técnica"}
                    <span className="sr-only"> (abre em nova aba)</span>
                  </a>
                ) : (
                  <span className="italic">Orientação do Entendi (não é texto de lei).</span>
                )}
                {f.data_verificacao && <> Verificado em {formatarBR(f.data_verificacao)}.</>}
              </li>
            ))}
          </ol>
        </Secao>
      )}

      <Secao titulo="Limitações" id="s-limites">
        <ul className="list-disc space-y-1 pl-6 text-slate-800">
          <li>O Entendi descreve o documento. Ele não diz o que você deve fazer nem se a cobrança é devida.</li>
          <li>Conferir os dígitos do código não prova quem emitiu o documento: confira o beneficiário no aplicativo do seu banco.</li>
          <li>Os dados lidos de foto ou PDF podem ter erros. Sempre compare com o papel.</li>
          {r.revisao_pendente && <li>Nossa base de informações ainda está passando por revisão de um profissional.</li>}
          {r.afirmacoes_omitidas > 0 && (
            <li>
              {r.afirmacoes_omitidas === 1 ? "1 frase foi retirada" : `${r.afirmacoes_omitidas} frases foram retiradas`} porque não conseguimos ligá-la a
              um trecho do documento ou a uma fonte.
            </li>
          )}
        </ul>
      </Secao>
    </div>
  );
}

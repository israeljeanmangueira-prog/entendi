"use client";

import { useState } from "react";
import { formatarBR } from "@/lib/calendar/datas";
import { formatarReais } from "@/lib/pipeline/validadores";
import type { Afirmacao, FonteUsada, RespostaExplicar, ResultadoDocumento } from "@/lib/schemas";
import { AlertaGolpe, AvisoModoSimples, Botao, Secao } from "./comum";

type Ok = Exclude<Extract<RespostaExplicar, { ok: true }>, ResultadoDocumento>;

export function montarResumo(r: Ok): string {
  const n = numeracao(r.fontes);
  const ref = (a: Afirmacao) => ` [${a.base_ids.map((i) => n.get(i)).filter(Boolean).join(", ")}]`;
  const l: string[] = [];
  l.push("RESUMO DA NOTIFICAÇÃO (gerado pelo Entendi, não é orientação jurídica)");
  l.push(`Gerado em ${formatarBR(r.hoje)}`);
  l.push("");
  l.push("O QUE É ESTE DOCUMENTO");
  r.explicacao.o_que_e.forEach((a) => l.push(`- ${a.texto}${ref(a)}`));
  l.push("");
  l.push("DADOS CONFIRMADOS");
  for (const [k, v] of linhasDados(r)) l.push(`- ${k}: ${v}`);
  l.push("");
  l.push("PRAZOS");
  for (const p of r.prazos) {
    l.push(`- ${p.nome}: ${p.data_limite ? `${formatarBR(p.data_limite)} (${p.dia_semana})` : "não informado"}`);
    if (p.dias_corridos_restantes !== null) l.push(`  ${textoFaltam(p.dias_corridos_restantes, p.dias_uteis_restantes)}`);
    p.avisos.forEach((a) => l.push(`  Atenção: ${a}`));
  }
  r.valores.forEach((v) => l.push(`- ${v.nome}: ${formatarReais(v.valor_centavos)} (${v.formula})`));
  if (r.alertas.length) {
    l.push("");
    l.push("PONTOS DE ATENÇÃO");
    r.alertas.forEach((a) => l.push(`- ${a.mensagem}`));
  }
  l.push("");
  l.push("OPÇÕES");
  r.explicacao.opcoes.forEach((a) => l.push(`- ${a.texto}${ref(a)}`));
  l.push("");
  l.push("QUANDO BUSCAR AJUDA");
  r.explicacao.quando_buscar_ajuda.forEach((a) => l.push(`- ${a.texto}${ref(a)}`));
  l.push("");
  l.push("FONTES");
  r.fontes.forEach((f, i) => l.push(`[${i + 1}] ${f.titulo}${f.referencia ? `, ${f.referencia}` : ""}: ${f.natureza === "legal" ? f.fonte : "orientação do Entendi"}${f.data_verificacao ? ` (verificado em ${formatarBR(f.data_verificacao)})` : ""}`));
  l.push("");
  l.push("Atenção: golpes com boletos e links falsos de multa são comuns. Confira no site oficial do órgão autuador.");
  return l.join("\n");
}

function numeracao(fontes: FonteUsada[]) {
  return new Map(fontes.map((f, i) => [f.id, i + 1]));
}

function textoFaltam(corridos: number, uteis: number | null) {
  if (corridos < 0) return `A data já passou há ${-corridos} dias.`;
  if (corridos === 0) return "A data é hoje.";
  return `Faltam ${corridos} ${corridos === 1 ? "dia corrido" : "dias corridos"}${uteis !== null ? ` (${uteis} ${uteis === 1 ? "dia útil" : "dias úteis"})` : ""}.`;
}

function linhasDados(r: Ok): [string, string][] {
  const c = r.campos;
  const linhas: [string, string | null][] = [
    ["Tipo", c.tipo_documento === "autuacao" ? "Notificação de autuação" : "Notificação de penalidade"],
    ["Órgão autuador", c.orgao_autuador],
    ["Data da infração", c.data_infracao && formatarBR(c.data_infracao)],
    ["Data de emissão", c.data_emissao && formatarBR(c.data_emissao)],
    ["Código da infração", c.codigo_infracao],
    ["Descrição", c.descricao],
    ["Valor", c.valor_centavos !== null ? formatarReais(c.valor_centavos) : null],
    ["Local", c.local],
  ];
  return linhas.map(([k, v]) => [k, v ?? "não informado"]);
}

function ListaAfirmacoes({ itens, num, fontes }: { itens: Afirmacao[]; num: Map<string, number>; fontes: FonteUsada[] }) {
  const porId = new Map(fontes.map((f) => [f.id, f]));
  if (itens.length === 0) {
    return <p>Não tenho informação verificada sobre isso. Procure o órgão autuador ou um profissional.</p>;
  }
  return (
    <ul className="list-disc space-y-2 pl-6">
      {itens.map((a, i) => (
        <li key={i}>
          {a.texto}{" "}
          <span className="whitespace-nowrap text-sm">
            {a.base_ids.map((id) => (
              <a key={id} href={`#fonte-${id}`} className="ml-1 text-blue-800 underline" aria-label={`Fonte ${num.get(id)}`}>
                [{num.get(id)}]
              </a>
            ))}
          </span>
          <NaoRevisado fontes={a.base_ids.map((id) => porId.get(id)).filter((f): f is FonteUsada => !!f)} />
        </li>
      ))}
    </ul>
  );
}

/** Junto de cada afirmação cuja fonte ainda não teve revisão profissional aprovada (seção 8). */
export function NaoRevisado({ fontes }: { fontes: FonteUsada[] }) {
  const pendentes = fontes.filter((f) => f.revisao_humana !== "aprovada");
  if (pendentes.length === 0) return null;
  return (
    <span className="mt-1 block text-sm text-slate-700">
      Conteúdo ainda não revisado por profissional.{" "}
      {pendentes
        .map((f) => `Fonte: ${f.referencia ?? f.titulo}${f.data_verificacao ? `, verificada em ${formatarBR(f.data_verificacao)}` : ""}.`)
        .join(" ")}
    </span>
  );
}

export function Resultado({ r, onReiniciar }: { r: Ok; onReiniciar: () => void }) {
  const [copiado, setCopiado] = useState<"" | "ok" | "erro">("");
  const num = numeracao(r.fontes);
  const revisaoPendente = r.revisao_pendente;

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(montarResumo(r));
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
        {copiado === "ok" ? "Resumo copiado." : copiado === "erro" ? "Não foi possível copiar. Use a opção Imprimir." : ""}
      </p>

      <AvisoModoSimples texto={r.aviso_llm} />

      <div className="mt-4">
        <AlertaGolpe />
      </div>

      <Secao titulo="O que é este documento" id="s-oque">
        <ListaAfirmacoes itens={r.explicacao.o_que_e} num={num} fontes={r.fontes} />
      </Secao>

      <Secao titulo="Dados que você confirmou" id="s-dados">
        <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-[max-content_1fr]">
          {linhasDados(r).map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="font-semibold">{k}</dt>
              <dd className="mb-2 sm:mb-0">{v}</dd>
            </div>
          ))}
        </dl>
      </Secao>

      <Secao titulo="Prazos" id="s-prazos">
        {r.prazos.map((p) => (
          <div key={p.nome} className="rounded-xl border-2 border-blue-800 p-4">
            <h3 className="font-semibold">{p.nome}</h3>
            {p.data_limite ? (
              <>
                <p className="mt-1 text-2xl font-bold">
                  {formatarBR(p.data_limite)} <span className="text-lg font-normal">({p.dia_semana})</span>
                </p>
                <p className="mt-1 text-lg">{textoFaltam(p.dias_corridos_restantes!, p.dias_uteis_restantes)}</p>
              </>
            ) : null}
            {p.avisos.length > 0 && (
              <ul className="mt-2 list-disc pl-6 text-slate-800">
                {p.avisos.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            )}
            <details className="mt-2">
              <summary className="cursor-pointer text-blue-800 underline">Como calculamos</summary>
              <p className="mt-1 text-sm">{p.formula}</p>
              <p className="text-sm">
                Origem: data impressa no documento, confirmada por você. Os dias úteis contam de segunda a sexta, sem feriados nacionais.
                {p.base_ids.length > 0 && (
                  <>
                    {" "}Fontes:
                    {p.base_ids.map((id) => (
                      <a key={id} href={`#fonte-${id}`} className="ml-1 text-blue-800 underline">
                        [{num.get(id)}]
                      </a>
                    ))}
                  </>
                )}
              </p>
            </details>
          </div>
        ))}
        {r.valores.map((v) => (
          <div key={v.nome} className="mt-3 rounded-xl border border-slate-400 p-4">
            <h3 className="font-semibold">{v.nome}</h3>
            <p className="text-xl font-bold">{formatarReais(v.valor_centavos)}</p>
            <p className="text-sm">
              Cálculo: {v.formula}.{" "}
              {v.base_ids.map((id) => (
                <a key={id} href={`#fonte-${id}`} className="text-blue-800 underline">
                  [{num.get(id)}]
                </a>
              ))}
            </p>
          </div>
        ))}
        {r.alertas.length > 0 && (
          <div className="mt-4 rounded-xl border-2 border-amber-600 bg-amber-50 p-4 text-amber-950">
            <h3 className="font-semibold">Pontos de atenção</h3>
            <ul className="mt-1 list-disc space-y-1 pl-6">
              {r.alertas.map((a) => (
                <li key={a.codigo}>
                  {a.mensagem}{" "}
                  {a.base_ids.map((id) => (
                    <a key={id} href={`#fonte-${id}`} className="text-blue-900 underline">
                      [{num.get(id)}]
                    </a>
                  ))}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Secao>

      <Secao titulo="Opções possíveis" id="s-opcoes">
        <p className="mb-2 text-slate-800">Estas são as possibilidades que a lei descreve. A decisão é sua.</p>
        <ListaAfirmacoes itens={r.explicacao.opcoes} num={num} fontes={r.fontes} />
        <h3 className="mt-4 font-semibold">Quando buscar ajuda</h3>
        <div className="mt-1">
          <ListaAfirmacoes itens={r.explicacao.quando_buscar_ajuda} num={num} fontes={r.fontes} />
        </div>
      </Secao>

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

      <Secao titulo="Limitações" id="s-limites">
        <ul className="list-disc space-y-1 pl-6 text-slate-800">
          <li>Este resumo não é orientação jurídica. Ele descreve o documento e o que a lei diz, sem dizer o que você deve fazer.</li>
          <li>Os dados foram lidos de uma foto ou PDF e podem ter erros. Sempre compare com o papel.</li>
          <li>A contagem de dias úteis não inclui feriados estaduais e municipais.</li>
          {revisaoPendente && <li>Nossa base de informações ainda está passando por revisão de um profissional do direito.</li>}
          {r.afirmacoes_omitidas > 0 && (
            <li>
              {r.afirmacoes_omitidas === 1 ? "1 frase foi retirada" : `${r.afirmacoes_omitidas} frases foram retiradas`} desta explicação porque
              não conseguimos ligá-la a uma fonte verificada.
            </li>
          )}
          {r.sem_cobertura && <li>Não temos informação verificada suficiente sobre este caso.</li>}
        </ul>
      </Secao>
    </div>
  );
}

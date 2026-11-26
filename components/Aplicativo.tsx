"use client";

import { useEffect, useRef, useState } from "react";
import { AlertaGolpe } from "@/components/comum";
import { Confirmacao } from "@/components/Confirmacao";
import { ConfirmacaoDocumento } from "@/components/ConfirmacaoDocumento";
import { Envio } from "@/components/Envio";
import { Resultado } from "@/components/Resultado";
import { ResultadoDocumento } from "@/components/ResultadoDocumento";
import {
  DECLARACAO_TESTE,
  type CamposConfirmados,
  type ConfirmacaoDocumento as ConfirmacaoDoc,
  type RespostaAnalisar,
  type RespostaExplicar,
} from "@/lib/schemas";
import { SeloRisco } from "./comum";

type AnaliseOk = Extract<RespostaAnalisar, { ok: true }>;

type Estado =
  | { etapa: "envio"; erro?: string; dica?: boolean }
  | { etapa: "lendo"; linha: boolean }
  | { etapa: "confirmar"; analise: AnaliseOk; ocupado: boolean; erro?: string }
  | { etapa: "resultado"; r: Extract<RespostaExplicar, { ok: true }> };

const TITULOS: Record<Estado["etapa"], string> = {
  envio: "Entenda seu documento",
  lendo: "Lendo o documento...",
  confirmar: "Confira os dados lidos",
  resultado: "Explicação do documento",
};

/** O que acontece no servidor, em ordem (mostrado durante a espera; não é uma barra de progresso). */
const ETAPAS_ARQUIVO = [
  "Procurar código de barras na imagem",
  "Ler o texto do documento (no nosso servidor)",
  "Esconder dados pessoais antes de qualquer outro passo",
  "Identificar o tipo de documento",
  "Conferir os dados que dá para conferir por cálculo",
];
const ETAPAS_LINHA = ["Conferir os dígitos verificadores", "Calcular banco, valor e vencimento pelo código"];

const ERRO_REDE = "Não foi possível enviar. Verifique sua internet e tente de novo.";

export function Aplicativo({ modoTeste }: { modoTeste: boolean }) {
  // Tudo fica só na memória desta aba. Nada é salvo no navegador.
  const [estado, setEstado] = useState<Estado>({ etapa: "envio" });
  const titulo = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    titulo.current?.focus();
  }, [estado.etapa]);

  const enviarAnalise = async (fd: FormData, linha: boolean) => {
    setEstado({ etapa: "lendo", linha });
    try {
      const res = await fetch("/api/analisar", { method: "POST", body: fd });
      const r = (await res.json()) as RespostaAnalisar;
      if (!r.ok) setEstado({ etapa: "envio", erro: r.mensagem, dica: r.motivo === "ilegivel" });
      else if (r.fluxo === "documento" && r.resultado) setEstado({ etapa: "resultado", r: r.resultado });
      else setEstado({ etapa: "confirmar", analise: r, ocupado: false });
    } catch {
      setEstado({ etapa: "envio", erro: ERRO_REDE });
    }
  };

  const analisar = (f: File, declarou: boolean) => {
    if (f.size > 10 * 1024 * 1024) {
      setEstado({ etapa: "envio", erro: "O arquivo passa de 10 MB. Tente uma foto menor." });
      return;
    }
    const fd = new FormData();
    fd.append("arquivo", f);
    if (declarou) fd.append("declaracao", DECLARACAO_TESTE);
    void enviarAnalise(fd, false);
  };

  const analisarLinha = (linha: string, declarou: boolean) => {
    const fd = new FormData();
    fd.append("linha", linha);
    if (declarou) fd.append("declaracao", DECLARACAO_TESTE);
    void enviarAnalise(fd, true);
  };

  const confirmar = async (c: CamposConfirmados | ConfirmacaoDoc) => {
    if (estado.etapa !== "confirmar") return;
    setEstado({ ...estado, ocupado: true, erro: undefined });
    try {
      const res = await fetch("/api/explicar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(c),
      });
      const r = (await res.json()) as RespostaExplicar;
      if (r.ok) setEstado({ etapa: "resultado", r });
      else setEstado({ ...estado, ocupado: false, erro: r.mensagem });
    } catch {
      setEstado({ ...estado, ocupado: false, erro: ERRO_REDE });
    }
  };

  const reiniciar = () => setEstado({ etapa: "envio" });
  const etapas = estado.etapa === "lendo" && estado.linha ? ETAPAS_LINHA : ETAPAS_ARQUIVO;

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-6 sm:py-10">
      {modoTeste && (
        <p role="note" className="nao-imprimir mb-4 rounded-lg border-2 border-amber-700 bg-amber-50 p-3 text-amber-950">
          <strong>Modo de teste.</strong> Este site está em fase de testes: use somente documentos fictícios ou que você
          tenha autorização para usar. Não envie documentos de outras pessoas.
        </p>
      )}
      <p className="nao-imprimir text-sm font-semibold uppercase tracking-wide text-blue-800">Entendi</p>
      <h1 ref={titulo} tabIndex={-1} className="mt-1 text-2xl font-bold sm:text-3xl">
        {TITULOS[estado.etapa]}
      </h1>

      <div aria-live="polite" className="sr-only">
        {estado.etapa === "lendo" ? "Lendo o documento. Isso pode levar até um minuto." : ""}
      </div>

      <div className="mt-4">
        {estado.etapa === "envio" && (
          <>
            {estado.erro && (
              <div role="alert" className="mb-4 rounded-lg border-2 border-red-700 bg-red-50 p-3 text-red-950">
                <p>{estado.erro}</p>
                {estado.dica && <p className="mt-1">Dica: coloque o papel numa mesa, com luz do dia, e mostre os quatro cantos.</p>}
              </div>
            )}
            <Envio onArquivo={analisar} onLinha={analisarLinha} ocupado={false} exigirDeclaracao={modoTeste} />
            <div className="mt-6">
              <AlertaGolpe />
            </div>
          </>
        )}

        {estado.etapa === "lendo" && (
          <div>
            <div className="flex items-center gap-3" aria-hidden="true">
              <span className="h-6 w-6 animate-spin rounded-full border-4 border-blue-800 border-t-transparent motion-reduce:animate-none" />
              <p>{estado.linha ? "Conferindo a linha digitável." : "Lendo o documento. Isso pode levar até um minuto."}</p>
            </div>
            <h2 className="mt-4 font-semibold">O que o Entendi faz agora</h2>
            <ol className="mt-2 list-decimal space-y-1 pl-6 text-slate-800">
              {etapas.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ol>
          </div>
        )}

        {estado.etapa === "confirmar" && (
          <>
            {estado.erro && (
              <p role="alert" className="mb-4 rounded-lg border-2 border-red-700 bg-red-50 p-3 text-red-950">
                {estado.erro}
              </p>
            )}
            {estado.analise.fluxo === "documento" ? (
              <ConfirmacaoDocumento analise={estado.analise} onConfirmar={confirmar} onVoltar={reiniciar} ocupado={estado.ocupado} />
            ) : (
              <>
                <SeloRisco risco={estado.analise.risco} texto="Explicação baseada em regras com fonte oficial. Confira com o órgão emissor se tiver dúvida." />
                <Confirmacao
                  campos={estado.analise.campos}
                  alertas={estado.analise.alertas}
                  avisoLlm={estado.analise.aviso_llm}
                  onConfirmar={confirmar}
                  onVoltar={reiniciar}
                  ocupado={estado.ocupado}
                />
              </>
            )}
          </>
        )}

        {estado.etapa === "resultado" &&
          ("fluxo" in estado.r && estado.r.fluxo === "documento" ? (
            <ResultadoDocumento r={estado.r} onReiniciar={reiniciar} />
          ) : (
            <Resultado r={estado.r as Exclude<typeof estado.r, { fluxo: "documento" }>} onReiniciar={reiniciar} />
          ))}
      </div>

      <footer className="nao-imprimir mt-12 border-t border-slate-300 pt-4 text-sm text-slate-700">
        O Entendi explica documentos. Ele não substitui um advogado, um contador nem o atendimento de quem emitiu o documento.
        Não guardamos seu documento.
      </footer>
    </main>
  );
}

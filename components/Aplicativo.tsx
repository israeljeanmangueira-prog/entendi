"use client";

import { useEffect, useRef, useState } from "react";
import { AlertaGolpe } from "@/components/comum";
import { Confirmacao } from "@/components/Confirmacao";
import { Envio } from "@/components/Envio";
import { Resultado } from "@/components/Resultado";
import { DECLARACAO_TESTE, type CamposConfirmados, type RespostaAnalisar, type RespostaExplicar } from "@/lib/schemas";

type Estado =
  | { etapa: "envio"; erro?: string }
  | { etapa: "lendo" }
  | { etapa: "confirmar"; analise: Extract<RespostaAnalisar, { ok: true }>; ocupado: boolean; erro?: string }
  | { etapa: "resultado"; r: Extract<RespostaExplicar, { ok: true }> };

const TITULOS: Record<Estado["etapa"], string> = {
  envio: "Entenda sua notificação de multa",
  lendo: "Lendo o documento...",
  confirmar: "Confira os dados lidos",
  resultado: "Explicação da sua notificação",
};

export function Aplicativo({ modoTeste }: { modoTeste: boolean }) {
  // Tudo fica só na memória desta aba. Nada é salvo no navegador.
  const [estado, setEstado] = useState<Estado>({ etapa: "envio" });
  const titulo = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    titulo.current?.focus();
  }, [estado.etapa]);

  const analisar = async (f: File, declarou: boolean) => {
    if (f.size > 10 * 1024 * 1024) {
      setEstado({ etapa: "envio", erro: "O arquivo passa de 10 MB. Tente uma foto menor." });
      return;
    }
    setEstado({ etapa: "lendo" });
    try {
      const fd = new FormData();
      fd.append("arquivo", f);
      if (declarou) fd.append("declaracao", DECLARACAO_TESTE);
      const res = await fetch("/api/analisar", { method: "POST", body: fd });
      const r = (await res.json()) as RespostaAnalisar;
      if (r.ok) setEstado({ etapa: "confirmar", analise: r, ocupado: false });
      else setEstado({ etapa: "envio", erro: r.mensagem });
    } catch {
      setEstado({ etapa: "envio", erro: "Não foi possível enviar. Verifique sua internet e tente de novo." });
    }
  };

  const confirmar = async (c: CamposConfirmados) => {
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
      setEstado({ ...estado, ocupado: false, erro: "Não foi possível enviar. Verifique sua internet e tente de novo." });
    }
  };

  const reiniciar = () => setEstado({ etapa: "envio" });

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
              <p role="alert" className="mb-4 rounded-lg border-2 border-red-700 bg-red-50 p-3 text-red-950">
                {estado.erro}
              </p>
            )}
            <Envio onArquivo={analisar} ocupado={false} exigirDeclaracao={modoTeste} />
            <div className="mt-6">
              <AlertaGolpe />
            </div>
          </>
        )}

        {estado.etapa === "lendo" && (
          <div className="flex items-center gap-3" aria-hidden="true">
            <span className="h-6 w-6 animate-spin rounded-full border-4 border-blue-800 border-t-transparent motion-reduce:animate-none" />
            <p>Lendo o documento. Isso pode levar até um minuto.</p>
          </div>
        )}

        {estado.etapa === "confirmar" && (
          <>
            {estado.erro && (
              <p role="alert" className="mb-4 rounded-lg border-2 border-red-700 bg-red-50 p-3 text-red-950">
                {estado.erro}
              </p>
            )}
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

        {estado.etapa === "resultado" && <Resultado r={estado.r} onReiniciar={reiniciar} />}
      </div>

      <footer className="nao-imprimir mt-12 border-t border-slate-300 pt-4 text-sm text-slate-700">
        O Entendi explica documentos. Ele não substitui um advogado nem o atendimento do órgão autuador. Não guardamos seu documento.
      </footer>
    </main>
  );
}

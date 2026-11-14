"use client";

import { useRef } from "react";

const ACEITOS = "image/jpeg,image/png,application/pdf";

export function Envio({ onArquivo, ocupado }: { onArquivo: (f: File) => void; ocupado: boolean }) {
  const camera = useRef<HTMLInputElement>(null);
  const arquivo = useRef<HTMLInputElement>(null);

  const escolher = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) onArquivo(f);
  };

  return (
    <div>
      <p>
        Envie uma foto ou o PDF da <strong>notificação de multa de trânsito</strong>. Vamos explicar o documento, mostrar
        os prazos e as opções, sempre com a fonte.
      </p>
      <ul className="mt-3 list-disc pl-6 text-slate-800">
        <li>Fotografe o papel inteiro, com boa luz e sem sombra.</li>
        <li>Aceitamos JPG, PNG ou PDF de até 10 MB.</li>
      </ul>

      <div className="mt-5 flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          disabled={ocupado}
          onClick={() => camera.current?.click()}
          className="min-h-14 rounded-lg bg-blue-800 px-5 py-3 text-lg font-semibold text-white hover:bg-blue-900 disabled:opacity-60"
        >
          Tirar foto do documento
        </button>
        <button
          type="button"
          disabled={ocupado}
          onClick={() => arquivo.current?.click()}
          className="min-h-14 rounded-lg border-2 border-slate-700 bg-white px-5 py-3 text-lg font-semibold hover:bg-slate-100 disabled:opacity-60"
        >
          Escolher arquivo
        </button>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={escolher} />
      <input ref={arquivo} type="file" accept={ACEITOS} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={escolher} />

      <details className="mt-6 rounded-lg bg-slate-100 p-4">
        <summary className="cursor-pointer font-semibold">O que acontece com o meu documento?</summary>
        <ul className="mt-2 list-disc pl-6">
          <li>O documento é lido no nosso servidor e descartado logo depois. Nada é guardado.</li>
          <li>
            Antes de usarmos inteligência artificial, escondemos CPF, CNH, placa, nome, endereço e outros dados pessoais.
          </li>
          <li>Não pedimos login e não usamos ferramentas de rastreamento.</li>
        </ul>
      </details>
    </div>
  );
}

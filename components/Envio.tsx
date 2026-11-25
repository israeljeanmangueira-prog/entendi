"use client";

import { useId, useRef, useState } from "react";

const ACEITOS = "image/jpeg,image/png,application/pdf";

export function Envio({
  onArquivo,
  ocupado,
  exigirDeclaracao,
}: {
  onArquivo: (f: File, declarou: boolean) => void;
  ocupado: boolean;
  /** Modo de teste: o usuário precisa declarar que o documento é fictício ou autorizado. */
  exigirDeclaracao: boolean;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  const [declarou, setDeclarou] = useState(false);
  const idDeclaracao = useId();
  const bloqueado = ocupado || (exigirDeclaracao && !declarou);

  const escolher = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) onArquivo(f, declarou);
  };

  return (
    <div>
      <p>
        Envie uma foto ou o PDF da <strong>notificação de multa de trânsito</strong>. Vamos explicar o documento, mostrar
        os prazos e as opções, sempre com a fonte.
      </p>
      <h2 className="mt-4 text-lg font-bold text-slate-900">Para a foto sair legível</h2>
      <ul className="mt-2 list-disc pl-6 text-slate-800">
        <li>Coloque o papel aberto numa mesa, bem plano, sem dobras.</li>
        <li>Use boa luz, de preferência luz do dia. Evite o flash e a sombra do celular ou da mão.</li>
        <li>Segure o celular reto, paralelo ao papel, e mostre os quatro cantos da folha.</li>
        <li>Espere a imagem ficar nítida antes de tirar a foto.</li>
        <li>Aceitamos JPG, PNG ou PDF de até 10 MB.</li>
      </ul>

      {exigirDeclaracao && (
        <div className="mt-5 flex items-start gap-3 rounded-lg border-2 border-amber-700 bg-amber-50 p-3">
          <input
            id={idDeclaracao}
            type="checkbox"
            checked={declarou}
            onChange={(e) => setDeclarou(e.target.checked)}
            className="mt-1 h-6 w-6 shrink-0"
          />
          <label htmlFor={idDeclaracao} className="text-amber-950">
            Declaro que este documento é <strong>fictício</strong> ou que <strong>tenho autorização</strong> para usá-lo, e
            que ele não traz dados de outras pessoas.
          </label>
        </div>
      )}

      <div className="mt-5 flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          disabled={bloqueado}
          aria-describedby={exigirDeclaracao && !declarou ? idDeclaracao : undefined}
          onClick={() => camera.current?.click()}
          className="min-h-14 rounded-lg bg-blue-800 px-5 py-3 text-lg font-semibold text-white hover:bg-blue-900 disabled:opacity-60"
        >
          Tirar foto do documento
        </button>
        <button
          type="button"
          disabled={bloqueado}
          aria-describedby={exigirDeclaracao && !declarou ? idDeclaracao : undefined}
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

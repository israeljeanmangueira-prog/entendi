import type { ReactNode } from "react";

export function AlertaGolpe() {
  return (
    <aside
      aria-labelledby="titulo-golpe"
      className="rounded-xl border-2 border-red-700 bg-red-50 p-4 text-red-950"
    >
      <h2 id="titulo-golpe" className="text-lg font-bold">
        <span aria-hidden="true">⚠️ </span>Cuidado com golpes
      </h2>
      <p className="mt-1">
        Existem boletos, mensagens e links falsos de multa. Antes de pagar qualquer valor, confira a multa no site ou
        aplicativo <strong>oficial</strong> do órgão que aparece no documento, digitando o endereço você mesmo. Não use
        links recebidos por mensagem, e-mail ou SMS.
      </p>
    </aside>
  );
}

export function Botao({
  children,
  variante = "primario",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variante?: "primario" | "secundario" }) {
  const base =
    "inline-flex min-h-12 items-center justify-center rounded-lg px-5 py-3 text-base font-semibold disabled:cursor-not-allowed disabled:opacity-60";
  const cores =
    variante === "primario"
      ? "bg-blue-800 text-white hover:bg-blue-900"
      : "border-2 border-slate-700 bg-white text-slate-900 hover:bg-slate-100";
  return (
    <button {...props} className={`${base} ${cores} ${props.className ?? ""}`}>
      {children}
    </button>
  );
}

export function Secao({ titulo, id, children }: { titulo: string; id: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-8">
      <h2 id={id} className="text-xl font-bold text-slate-900">
        {titulo}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** Aparece quando o Gemini não pôde ser usado (cota, falha) e o app usou o modo de regras. */
export function AvisoModoSimples({ texto }: { texto: string | null | undefined }) {
  if (!texto) return null;
  return (
    <p role="status" className="mt-3 rounded-lg border-2 border-sky-800 bg-sky-50 p-3 text-sky-950">
      <span className="font-semibold">Modo simplificado: </span>
      {texto}
    </p>
  );
}

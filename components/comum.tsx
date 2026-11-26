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

const SELO: Record<string, { nome: string; classe: string }> = {
  verde: { nome: "Verde: conferido por cálculo", classe: "border-emerald-800 bg-emerald-50 text-emerald-950" },
  amarelo: { nome: "Amarelo: explicado com regras e fontes", classe: "border-amber-700 bg-amber-50 text-amber-950" },
  vermelho: { nome: "Vermelho: documento técnico", classe: "border-red-800 bg-red-50 text-red-950" },
  cinza: { nome: "Cinza: baixa confiabilidade", classe: "border-slate-700 bg-slate-100 text-slate-950" },
};

/** Selo do nível de risco do plugin (seção 6), com explicação curta. A cor nunca é a única pista. */
export function SeloRisco({ risco, texto }: { risco: string; texto: string }) {
  const s = SELO[risco] ?? SELO.cinza;
  return (
    <p className={`mt-3 rounded-lg border-2 p-3 ${s.classe}`}>
      <span className="font-semibold">Nível de confiabilidade — {s.nome}. </span>
      {texto}
    </p>
  );
}

const ESTILO_ACHADO: Record<string, { rotulo: string; classe: string }> = {
  alerta: { rotulo: "Alerta", classe: "border-red-700 bg-red-50 text-red-950" },
  atencao: { rotulo: "Atenção", classe: "border-amber-700 bg-amber-50 text-amber-950" },
  info: { rotulo: "Informação", classe: "border-sky-800 bg-sky-50 text-sky-950" },
};

/** Achados verificáveis (fatos), do mais grave ao menos grave. */
export function ListaAchados({ achados }: { achados: { codigo: string; severidade: string; mensagem: string }[] }) {
  if (achados.length === 0) return null;
  const ordem = ["alerta", "atencao", "info"];
  const lista = [...achados].sort((a, b) => ordem.indexOf(a.severidade) - ordem.indexOf(b.severidade));
  return (
    <ul className="space-y-2">
      {lista.map((a, i) => {
        const e = ESTILO_ACHADO[a.severidade] ?? ESTILO_ACHADO.info;
        return (
          <li key={`${a.codigo}-${i}`} className={`rounded-lg border-2 p-3 ${e.classe}`} role={a.severidade === "alerta" ? "alert" : undefined}>
            <span className="font-semibold">{e.rotulo}: </span>
            {a.mensagem}
          </li>
        );
      })}
    </ul>
  );
}

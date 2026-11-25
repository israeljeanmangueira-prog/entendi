import { Aplicativo } from "@/components/Aplicativo";
import { config } from "@/lib/config";

/** Lido a cada requisição: o modo (teste/produção) vem da configuração do servidor. */
export const dynamic = "force-dynamic";

export default function Pagina() {
  return <Aplicativo modoTeste={config().LLM_ENV === "test"} />;
}

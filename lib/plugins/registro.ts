/**
 * Registro de plugins. Classificação DETERMINÍSTICA por sinais primeiro; o LLM só entra quando nenhum
 * sinal casa (ambíguo). Plugins podem ser desligados por FEATURE_<ID>=false.
 */
import type { Config } from "@/lib/config";
import { normalizarTexto } from "@/lib/pipeline/extract";
import { pluginMulta } from "./multa_transito";
import type { DocumentPlugin } from "./tipos";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PluginQualquer = DocumentPlugin<any, any>;

/** Todos os plugins, em ordem de prioridade. */
export const PLUGINS: PluginQualquer[] = [pluginMulta];

export function pluginsHabilitados(cfg: Pick<Config, "features">): PluginQualquer[] {
  return PLUGINS.filter((p) => cfg.features[p.id] !== false);
}

export function pluginPorId(id: string): PluginQualquer | undefined {
  return PLUGINS.find((p) => p.id === id);
}

/** Plugins cujos sinais casam com o texto, do maior para o menor peso total. */
export function classificarPorSinais(texto: string, plugins: PluginQualquer[]): { plugin: PluginQualquer; peso: number; sinais: string[] }[] {
  const t = normalizarTexto(texto);
  return plugins
    .map((plugin) => {
      const sinais = plugin.classifySignals.filter((s) => s.padrao.test(t));
      return { plugin, peso: sinais.reduce((a, s) => a + s.peso, 0), sinais: sinais.map((s) => s.id) };
    })
    .filter((x) => x.peso > 0)
    .sort((a, b) => b.peso - a.peso);
}

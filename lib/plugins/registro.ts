/**
 * Registro de plugins. Classificação DETERMINÍSTICA por sinais primeiro; o LLM só entra quando nenhum
 * sinal casa (ambíguo). Plugins podem ser desligados por FEATURE_<ID>=false.
 */
import type { Config } from "@/lib/config";
import { ehDecodificado } from "@/lib/documentos/febraban";
import type { CodigoEncontrado } from "@/lib/pipeline/barcode";
import { normalizarTexto } from "@/lib/pipeline/extract";
import { pluginBoleto } from "./boleto_bancario";
import { pluginGenerico } from "./generico";
import { pluginGuia } from "./guia_arrecadacao";
import { pluginMulta } from "./multa_transito";
import type { DocumentPlugin } from "./tipos";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PluginQualquer = DocumentPlugin<any, any>;

/** Todos os plugins, em ordem de prioridade (desempate). A multa vem antes: notificação com boleto anexo é multa. */
export const PLUGINS: PluginQualquer[] = [pluginMulta, pluginBoleto, pluginGuia, pluginGenerico];

/** Destino quando nenhum plugin reconhece o documento (seção 9). Não tem sinais. */
export const ID_GENERICO = pluginGenerico.id;

/** boleto (47 dígitos ou código que não começa com 8) ou arrecadação (48, ou código com 8) */
export function tipoDoCodigo(c: CodigoEncontrado): "boleto" | "arrecadacao" {
  if (ehDecodificado(c.resultado)) return c.resultado.tipo === "boleto" ? "boleto" : "arrecadacao";
  return c.digitos.length === 48 || (c.digitos.length === 44 && c.digitos[0] === "8") ? "arrecadacao" : "boleto";
}

export function pluginsHabilitados(cfg: Pick<Config, "features">): PluginQualquer[] {
  return PLUGINS.filter((p) => cfg.features[p.id] !== false);
}

export function pluginPorId(id: string): PluginQualquer | undefined {
  return PLUGINS.find((p) => p.id === id);
}

/** Plugins cujos sinais casam com o texto ou com os códigos encontrados, do maior para o menor peso total. */
export function classificarPorSinais(
  texto: string,
  plugins: PluginQualquer[],
  codigos: CodigoEncontrado[] = [],
): { plugin: PluginQualquer; peso: number; sinais: string[] }[] {
  const t = normalizarTexto(texto);
  const tipos = new Set(codigos.map(tipoDoCodigo));
  return plugins
    .map((plugin) => {
      const sinais = plugin.classifySignals.filter((s) => (s.codigo ? tipos.has(s.codigo) : (s.padrao?.test(t) ?? false)));
      return { plugin, peso: sinais.reduce((a, s) => a + s.peso, 0), sinais: sinais.map((s) => s.id) };
    })
    .filter((x) => x.peso > 0)
    .sort((a, b) => b.peso - a.peso);
}

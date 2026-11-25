import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Independência de provedor: SDK de LLM só dentro de lib/providers (seção 5.2).
  {
    files: ["**/*.{ts,tsx,mts,js,mjs}"],
    ignores: ["lib/providers/**", "tests/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["@google/genai", "@google/genai/*"], message: "SDK de provedor só em lib/providers." },
            { group: ["@anthropic-ai/sdk", "@anthropic-ai/sdk/*"], message: "SDK de provedor só em lib/providers." },
          ],
        },
      ],
    },
  },
  // Privacidade: só a redação cria MaskedText (o tipo exigido em toda chamada a provedor).
  {
    files: ["**/*.{ts,tsx}"],
    ignores: ["lib/pipeline/redact.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "TSAsExpression > TSTypeReference[typeName.name='MaskedText']",
          message: "Não crie MaskedText com 'as': use redigir() (lib/pipeline/redact.ts).",
        },
        {
          selector: "TSTypeAssertion > TSTypeReference[typeName.name='MaskedText']",
          message: "Não crie MaskedText com cast: use redigir() (lib/pipeline/redact.ts).",
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".tmp/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;

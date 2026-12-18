import js from "./mcps/node_modules/@eslint/js/src/index.js";
import globals from "./mcps/node_modules/globals/index.js";
import tseslint from "./mcps/node_modules/typescript-eslint/dist/index.js";

export default tseslint.config(
  {
    ignores: ["**/dist/**", "**/node_modules/**", ".agents/**", "examples/**"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["mcps/packages/*/src/**/*.ts"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
    rules: {
      eqeqeq: ["error", "always", { null: "ignore" }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
  {
    files: ["mcps/packages/mcp-*/src/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      // MCP servers communicate over stdio JSON-RPC; stdout console.log corrupts the protocol.
      "no-console": ["error", { allow: ["error", "warn"] }],
    },
  },
  {
    files: ["scripts/*.mjs", "mcps/scripts/*.mjs"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
    rules: {
      eqeqeq: ["error", "always", { null: "ignore" }],
      "@typescript-eslint/no-unused-vars": "off",
      "no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
);

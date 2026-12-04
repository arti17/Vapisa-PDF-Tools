import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import pluginVue from "eslint-plugin-vue";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "node_modules", "src-tauri"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...pluginVue.configs["flat/recommended"],
  {
    // <script setup lang="ts"> blocks are parsed with the TypeScript parser.
    files: ["**/*.vue"],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
    rules: {
      // Component file names follow PLAN.md (Toolbar.vue).
      "vue/multi-word-component-names": "off",
    },
  },
  {
    languageOptions: { globals: globals.browser },
  },
  // Must be last: turns off formatting rules that would fight with Prettier.
  prettier,
);

import svelteParser from 'svelte-eslint-parser';
import theHumPlugin from './eslint-plugin-thehum/index.js';
import * as tsParser from './eslint-plugin-thehum/ts-parser.js';

export default [
  {
    // .ts files are type-checked by tsc, not ESLint (typescript-eslint does not support TypeScript 7).
    ignores: ['node_modules/**', 'dist/**', '.wrangler/**', 'coverage/**', '**/*.ts'],
  },
  {
    // <script lang="ts"> is parsed by our own acorn-based parser, not typescript-eslint.
    files: ['**/*.svelte'],
    languageOptions: { parser: svelteParser, parserOptions: { parser: tsParser } },
  },
  {
    files: ['**/*.js', '**/*.svelte'],
    plugins: {
      thehum: theHumPlugin,
    },
    rules: {
      'thehum/no-css-frameworks': 'error',
      'thehum/approved-fonts-only': 'error',
    },
  },
];

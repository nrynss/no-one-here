import svelteParser from 'svelte-eslint-parser';
import theHumPlugin from './eslint-plugin-thehum/index.js';

export default [
  {
    // TS files are type-checked by tsc; exclude them from ESLint
    // (typescript-eslint does not yet support TypeScript 7).
    // .svelte files are excluded too: no Svelte parser is installed, so ESLint cannot read them.
    // shortcut: thehum rules do not run on .svelte; add svelte-eslint-parser to lint them.
    ignores: ['node_modules/**', 'dist/**', '.wrangler/**', 'coverage/**', '**/*.ts', '**/*.svelte'],
  },
  { files: ['**/*.svelte'], languageOptions: { parser: svelteParser } },
  {
    files: ['**/*.js', '**/*.svelte'],
    plugins: {
      thehum: theHumPlugin,
    },
    rules: {
      'thehum/no-css-frameworks': 'error',
      'thehum/approved-fonts-only': 'warn',
    },
  },
];

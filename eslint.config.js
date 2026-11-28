import theHumPlugin from './eslint-plugin-thehum/index.js';

export default [
  {
    // TS files are type-checked by tsc; exclude them from ESLint
    // (typescript-eslint does not yet support TypeScript 7)
    ignores: ['node_modules/**', 'dist/**', '.wrangler/**', 'coverage/**', '**/*.ts'],
  },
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

import theHumPlugin from './eslint-plugin-thehum/index.js';

export default [
  {
    ignores: ['node_modules/**', 'dist/**', '.wrangler/**', 'coverage/**'],
  },
  {
    files: ['**/*.ts', '**/*.js', '**/*.svelte'],
    plugins: {
      thehum: theHumPlugin,
    },
    rules: {
      'thehum/no-css-frameworks': 'error',
      'thehum/approved-fonts-only': 'warn',
    },
  },
];

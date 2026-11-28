import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  test: {
    environment: 'jsdom',
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
    },
  },
  resolve: {
    conditions: ['browser'],
    alias: {
      $core: new URL('./core', import.meta.url).pathname,
      $cast: new URL('./cast', import.meta.url).pathname,
    },
  },
});

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
    },
  },
  resolve: {
    alias: {
      $core: new URL('./core', import.meta.url).pathname,
      $cast: new URL('./cast', import.meta.url).pathname,
    },
  },
});

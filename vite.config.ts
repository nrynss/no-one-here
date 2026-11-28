import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';

// Cross-origin isolation: lets ONNX Runtime run WASM on several threads (SharedArrayBuffer), and
// Group 9's mic ring buffer needs it too. The deployed site must send the same two headers on every
// response (Group 15 deploy step; see design.md "Cross-origin isolation").
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  server: { headers: isolation },
  preview: { headers: isolation },
  plugins: [
    svelte(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        globPatterns: ['**/*.{js,css,html,wasm,woff2}'],
      },
    }),
  ],
  worker: {
    format: 'es',
  },
  resolve: {
    alias: {
      $core: '/core',
      $cast: '/cast',
    },
  },
});

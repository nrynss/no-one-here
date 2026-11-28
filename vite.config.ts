import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';
import { workbox } from './worker/pwa-workbox';

// Cross-origin isolation: lets ONNX Runtime run WASM on several threads (SharedArrayBuffer), and
// Group 9's mic ring buffer needs it too. The deployed site must send the same two headers on every
// response (Group 15 deploy step; see design.md "Cross-origin isolation").
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

// ONNX Runtime's bundles point at their own wasm files, and Vite copies them into dist/. Two are
// over the 25 MiB Workers assets limit, and every worker overrides wasmPaths to read the wasm from
// R2 (models/<name>/ort/, hash-checked against the manifest), so none of the copies is ever fetched.
const dropBundledWasm: Plugin = {
  name: 'drop-bundled-wasm',
  apply: 'build',
  generateBundle(_o, bundle) {
    for (const name of Object.keys(bundle)) if (name.endsWith('.wasm')) delete bundle[name];
  },
};

export default defineConfig({
  server: { headers: isolation },
  preview: { headers: isolation },
  plugins: [
    svelte(),
    dropBundledWasm,
    VitePWA({
      registerType: 'autoUpdate',
      workbox,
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

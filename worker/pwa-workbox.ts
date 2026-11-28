// Paths the Worker answers itself. The service worker must never serve index.html for them,
// or a returning visitor clicking the magic link (/auth/verify) never reaches the Worker.
export const WORKER_PATHS = [/^\/auth(\/|$)/, /^\/save(\/|$)/, /^\/models\//, /^\/artefacts\//];

export const workbox = {
  globPatterns: ['**/*.{js,css,html,wasm,woff2}'],
  // The cast, voice and speech workers and the ONNX wasm are megabytes. They load from the network when
  // needed (the model weights do too) and are not part of the offline app shell.
  globIgnores: ['**/*.worker-*.js', '**/*.wasm'],
  navigateFallbackDenylist: WORKER_PATHS,
};

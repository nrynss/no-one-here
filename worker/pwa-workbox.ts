// Paths the Worker answers itself. The service worker must never serve index.html for them,
// or a returning visitor clicking the magic link (/auth/verify) never reaches the Worker.
export const WORKER_PATHS = [/^\/auth(\/|$)/, /^\/save(\/|$)/, /^\/models\//, /^\/artefacts\//];

export const workbox = {
  globPatterns: ['**/*.{js,css,html,wasm,woff2}'],
  navigateFallbackDenylist: WORKER_PATHS,
};

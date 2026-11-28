# No One Here

A fully-playable in-browser horror ARG.

## Stack

- **UI**: Svelte 5 + Vite (SPA, no SvelteKit)
- **Cast engine**: LFM2.5-350M ONNX via onnxruntime-web (WebGPU)
- **TTS**: Kokoro-82M via kokoro-js (WASM)
- **STT**: Moonshine Tiny + Silero VAD
- **Deploy**: Cloudflare Workers Paid + R2

## Development

```sh
pnpm install
pnpm dev        # Vite dev server
pnpm tsc        # Type check
pnpm lint       # ESLint
pnpm test       # Vitest
pnpm solve      # Puzzle solvability check
pnpm build      # Production build
```

## CI gate

Every PR must pass: `pnpm tsc --noEmit`, `pnpm lint`, `pnpm test`, `pnpm solve`.

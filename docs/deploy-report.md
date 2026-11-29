# Deploy report: audio pack release (2026-11-29)

Deployed `main` at `ea7f8b2` (PRs #30 to #37) with `pnpm build` and `wrangler deploy`. Worker version id `f13ceedd-657e-4815-bbde-e1a936eb8ad9`. URL: https://no-one-here.rocknarayan.workers.dev. Accounts stay off (no secrets).

| Check | Result |
|---|---|
| `pnpm check-asset-size` | pass |
| 70 audio pack files, HEAD on `/models/audio-pack/<id>.ulaw` | 70 of 70 answer 200 with `content-length` equal to `sizeBytes` in `public/audio-pack.json` |
| `/audio-pack.json` | 200 `application/json` |
| `/`, `/artefacts/index.html` | 200 |
| COOP `same-origin`, COEP `require-corp` | present on every path checked |
| `/models/cast/ort/ort-wasm-simd-threaded.asyncify.wasm` | 200 `application/wasm`, 28747738 bytes |
| `/models/lfm2.5-350m-q4.onnx` | 200, 183442 bytes (the graph; weights are in `_data`) |
| `POST /auth/request` | 503 `{"error":"unavailable"}` |
| `GET /auth/verify?token=x` | 400 `{"error":"invalid_token"}`. It is not a 503: verify rejects the token before it checks for the secret. |
| Chrome (Playwright, swiftshader WebGPU) at 1366x768 and 3840x2160 | first screen loads, `crossOriginIsolated` true, HELP opens, Beat 1 contact (`torch042: who is this?`) arrives, no failed requests, no foreign origins |
| `pnpm solve` seeds 0 to 99 | 100 of 100 pass |

Screenshots were taken to `/tmp/live-shots/` (not committed).

## Not verified

- The pack file fetch in a browser. A 100 s run after CONNECT (VOICE MODEM) made no `audio-pack` request. Headless Chrome has no real audio or GPU, so TTS may never start. The files and manifest are served correctly.
- Hearing audio, real GPU speed, other browsers, offline replay.

# Deploy report (tasks 15.3 to 15.5)

Production URL: https://no-one-here.rocknarayan.workers.dev
Deployed from `g15c-deploy` on top of `main` at `bbadf45`. Date: 2026-11-29.

## What changed

- `wrangler.toml`: real KV namespace id (`no-one-here-accounts`).
- `wrangler.toml`: `html_handling = "none"` under `[assets]`. The first deploy used the default (`auto-trailing-slash`), which answers `/artefacts/index.html` with a 307 to `/artefacts/`. The shell fetches artefacts with `redirect: 'error'`, so the archive pane showed "404 — FILE NOT FOUND". With `none`, `/artefacts/index.html` and `/artefacts/wakefield/*.html` answer 200 with no redirect. After the change the archive pane loads and the request failure is gone.

## Accounts

`AUTH_SECRET` and `RESEND_API_KEY` are not set. `POST /auth/request` answers `503` with a JSON body. Guest play does not call `/auth`.

## Smoke test

| Check | Result |
|---|---|
| COOP `same-origin` and COEP `require-corp` on `/`, `/models/lfm2.5-350m-q4.onnx`, `/models/cast/ort/*`, `/auth/request` | yes (curl) |
| `crossOriginIsolated` in the page | true |
| `.mjs` content-type | `text/javascript` |
| `.wasm` content-type | `application/wasm` |
| `/artefacts/index.html` | 200 `text/html`, no redirect |
| `/models/cast/ort/ort-wasm-simd-threaded.asyncify.wasm` | 200, content-length 28747738, from R2 |
| `/models/lfm2.5-350m-q4.onnx_data` | 200, 293629952 bytes |
| Installer runs, modem line, reading background, progress bar | seen in page text within 9 s |
| "Press any key" then Beat 1 contact (`torch058: who is this?`, unknown@ mail) | delivered about 45 s after load |
| Requests to other origins during guest play | none |
| Failed requests | none (after the `html_handling` fix) |

Browser: Playwright Chromium 159 on Linux, headless, `--enable-unsafe-webgpu --use-angle=swiftshader`, autoplay allowed. The smoke scripts are not committed.

## Not verified

- Hearing the modem audio and the voice. Headless Chrome has no audio output, so only the text and requests were checked.
- Real GPU speed. WebGPU ran through software rendering, so timings are not representative.
- Sign-in end to end (no secrets).
- Service worker behaviour on a second visit and offline.
- Safari and Firefox.

## 15.5

`pnpm solve` (seed 0) exits 0. `eval-report.json` was not changed by the run.

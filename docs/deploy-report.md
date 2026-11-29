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

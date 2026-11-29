# Deploy checklist (tasks 15.3 to 15.5)

What the owner must provide or do. Read from `wrangler.toml`, `worker/`, `scripts/upload-r2.ts`, `vite.config.ts` and a local `pnpm build` on `main` at `aa1b2cf`. Nothing here has been run against Cloudflare.

## Deploy blockers (fixed in G15b)

1. **Oversize wasm.** `vite.config.ts` drops every bundled `.wasm` from `dist/` (no worker reads them: each sets its own `wasmPaths`). The cast worker now loads ONNX Runtime from `models/cast/ort/` (R2), hash-checked against the manifest. `pnpm check-asset-size` fails if any `dist/` file is over 25 MiB, and CI runs it after `pnpm build`.
2. **COOP and COEP.** `public/_headers` covers static assets. `worker/index.ts` adds both headers to every Worker response.
3. **Sign-in links.** `wrangler.toml` has `run_worker_first = ["/auth/*", "/save", "/models/*"]`. Check `/auth/verify` on a preview deploy.
4. **Tokenizers.** The four tokenizer files and the two cast ONNX Runtime files are in `public/manifest.json`, so `pnpm upload-r2` and `pnpm check-hashes` cover them.
5. **`/artefacts/`.** The home is `public/artefacts/`, served by Workers assets. The Worker's R2 route for it is removed. Do not upload artefacts to R2.

New R2 objects to upload (all under the manifest, so `pnpm upload-r2` picks them up): `models/lfm/tokenizer.json`, `models/lfm/tokenizer_config.json`, `models/d1/tokenizer.json`, `models/d1/tokenizer_config.json`, `models/cast/ort/ort-wasm-simd-threaded.asyncify.mjs`, `models/cast/ort/ort-wasm-simd-threaded.asyncify.wasm`. The last two come from `onnxruntime-web@1.31.1` (`node_modules/onnxruntime-web/dist/`, or `pnpm eval-gate --download`).

## What the owner provides

| Item | Where it is used | Notes |
|---|---|---|
| Cloudflare account on **Workers Paid** | `wrangler.toml` | Needed for R2 and KV at this size. |
| `wrangler login`, or an API token | `wrangler deploy` | Token needs Workers Scripts, Workers KV and R2 edit rights. |
| R2 bucket `no-one-here-assets` | `[[r2_buckets]]`, binding `R2` | Create it. The name is in `wrangler.toml` and the `--bucket` default of `upload-r2`. |
| KV namespace id | `[[kv_namespaces]]`, binding `KV` | `wrangler.toml` still has `id = "placeholder_kv_namespace_id"`. Create a namespace and put the real id there. |
| R2 S3 API token | `scripts/upload-r2.ts` | Env: `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`. Object read and write on the one bucket. |
| `AUTH_SECRET` (Worker secret) | `worker/account.ts` signs sign-in links and sessions (HS256) | Long random string. Without it `/auth` answers 503. |
| `RESEND_API_KEY` (Worker secret) | `worker/account.ts` sends the sign-in email | Without it `/auth` answers 503. |
| `MAIL_FROM` (optional var) | Resend "from" address | Default is `The Hum <login@mail.invalid>`, which Resend will not send from. Set a verified sender if accounts go live. |
| A Resend sending domain | DNS | Only if accounts go live. |
| Custom domain or `workers.dev` name | Cloudflare dashboard | Optional. |

Secrets are set with `wrangler secret put AUTH_SECRET` and `wrangler secret put RESEND_API_KEY`. Do not put them in `wrangler.toml`.

**R2 public access or a custom R2 domain is not needed.** The Worker reads R2 through its binding and serves `/models/*` on the site's own origin, which the game requires (same-origin, no CORS, COEP-safe). Leave the bucket private.

## Task 15.3: upload to R2

1. Put the model files at the manifest paths under one local folder (`models/lfm2.5-350m-q4f16.onnx`, and so on). `pnpm eval-gate --download` fetches them into `.cache/weights` (it also runs the gate).
2. Dry run: `pnpm upload-r2 --dir <folder> --dry-run`.
3. Real run with the three env vars set: `pnpm upload-r2 --dir <folder>`. It skips files whose ETag already matches and uses multipart for files over 100 MiB.
4. The tokenizer files and the cast ONNX Runtime files are in the manifest, so step 3 uploads them.
5. Run `pnpm check-hashes --dir <folder>` against the files to confirm each SHA-256 equals `public/manifest.json`.

## Task 15.4: deploy and smoke test

1. `pnpm build`, then `wrangler deploy`. Not run by this checklist.
2. Headers: `curl -sI https://<host>/` and `curl -sI https://<host>/models/lfm2.5-350m-q4.onnx` must both show COOP `same-origin` and COEP `require-corp`.
3. Types: a `.mjs` file answers `text/javascript`, a `.wasm` file answers `application/wasm`. The Worker sets these (`worker/index.ts`, `TYPES`) for R2 files. Check the assets side too.
4. Browser, Chrome with WebGPU: the installer runs, the modem plays, the reading background appears, the progress bar moves, and the Beat 1 contact arrives.
5. DevTools Network, guest play: every request is to the site's own host.
6. Service worker: `worker/pwa-workbox.ts` leaves workers and `.wasm` out of the precache and sets no `runtimeCaching`. The model and speech files come from the browser's HTTP cache (`Cache-Control: public, max-age=31536000, immutable` from the Worker). If offline reuse of those files is wanted, add a `runtimeCaching` rule for `/models/*` and the worker scripts. That is a code change and a decision for the owner.

## Task 15.5: final checks

1. `pnpm solve` against seed 0. Commit the new `eval-report.json`.
2. CI green on `main`.

## Audio pack (fixed contact lines)

`public/audio-pack.json` lists 70 pre-rendered lines (interruptions, nudges, mail and dialer hints, the reveal, Long Night). The files are `models/audio-pack/<key>.ulaw` (8-bit mu-law, 24 kHz, about 4.6 MiB in all) and are not in git. `pnpm audio-pack` renders them into `.cache/weights/models/audio-pack/` with the same Kokoro voices and text rewrite as live speech; the telephone filter is applied at playback. `pnpm upload-r2` and `pnpm check-hashes` cover them. The Worker already serves `/models/*` from R2. A line that is not in the pack, or a file that fails to load or verify, is spoken live. Re-run `pnpm audio-pack` whenever a fixed line changes; a test fails when the manifest is stale.

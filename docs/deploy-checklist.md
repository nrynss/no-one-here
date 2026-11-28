# Deploy checklist (tasks 15.3 to 15.5)

What the owner must provide or do. Read from `wrangler.toml`, `worker/`, `scripts/upload-r2.ts`, `vite.config.ts` and a local `pnpm build` on `main` at `aa1b2cf`. Nothing here has been run against Cloudflare.

## Blockers found in the code

These stop a correct deploy. Each needs a code change that is not part of the README PR.

1. **Two `.wasm` files in `dist/` are over the Workers assets limit of 25 MiB (26,214,400 bytes).** `pnpm build` writes `dist/assets/ort-wasm-simd-threaded.asyncify-AkdHdxrx.wasm` (28,747,738 bytes) and `...asyncify-CxOG5pUO.wasm` (26,861,777 bytes). `wrangler deploy` should refuse them. The third file, `...jsep-B0T3yYHD.wasm`, is 21.6 MB and fits. The cast worker imports `onnxruntime-web/webgpu`, and Vite bundles both. Fix: serve them from R2 under `/models/`, or point the cast worker's ONNX Runtime wasm path at R2 files, as the speech workers already do.
2. **No COOP and COEP headers anywhere in the deploy.** `vite.config.ts` sends them only for `vite` and `vite preview`. `worker/index.ts` and `wrangler.toml` set none, and there is no `public/_headers`. Needed on every response: `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (design.md, "Cross-origin isolation"). Static assets are served by Workers assets before the Worker runs, so a `public/_headers` file is the likely fix for them. The Worker's own responses (`/models/`, `/artefacts/`, `/auth`, `/save`) also need the two headers.
3. **Sign-in links may never reach the Worker.** `not_found_handling = "single-page-application"` returns `index.html` for page navigations that match no asset, without calling the Worker. A click on `/auth/verify?token=...` is a navigation. Likely fix: `run_worker_first = ["/auth/*", "/save", "/models/*"]` under `[assets]`. Check on a preview deploy. No sign-in form exists in the shell yet, so this only matters once one does.
4. **Four tokenizer files are not in `public/manifest.json`, so `pnpm upload-r2` does not upload them.** `cast/cast.worker.ts` fetches `models/lfm/tokenizer.json`, `models/lfm/tokenizer_config.json`, `models/d1/tokenizer.json` and `models/d1/tokenizer_config.json`. Without them in R2 the cast engine fails to start. Either add them to the manifest (with SHA-256) or upload them by hand. Sources are in `SOURCES` in `scripts/eval-gate.ts`.
5. **`/artefacts/` has two copies.** `public/artefacts/` is copied into `dist/`, so Workers assets serves it directly. The Worker also has an R2 route for `/artefacts/...`, but it is reached only if no asset matches. Decide one home. If R2 is the home, remove the files from `public/` or use `run_worker_first`. If assets is the home, the R2 route is dead code.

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

**R2 public access or a custom R2 domain is not needed.** The Worker reads R2 through its binding and serves `/models/*` and `/artefacts/*` on the site's own origin, which the game requires (same-origin, no CORS, COEP-safe). Leave the bucket private.

## Task 15.3: upload to R2

1. Put the model files at the manifest paths under one local folder (`models/lfm2.5-350m-q4f16.onnx`, and so on). `pnpm eval-gate --download` fetches them into `.cache/weights` (it also runs the gate).
2. Dry run: `pnpm upload-r2 --dir <folder> --dry-run`.
3. Real run with the three env vars set: `pnpm upload-r2 --dir <folder>`. It skips files whose ETag already matches and uses multipart for files over 100 MiB.
4. Upload the four tokenizer files (blocker 4) and the cast worker's wasm if it moves to R2 (blocker 1).
5. Run `pnpm check-hashes --dir <folder>` against the files to confirm each SHA-256 equals `public/manifest.json`.

Upload command for the `artefacts/` folder (only if R2 is its home, blocker 5) belongs to the owner. This repo has no script for it, because `upload-r2` handles only manifest entries under `models/`.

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

# Deploy report: landing page (main cddb711)

Date: 2026-11-29. Worktree `/tmp/deploy-landing`, branch `deploy-landing`, from origin/main `cddb711` (includes PR #50).

## Deploy

- `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm check-asset-size` (no file over 25 MiB), `pnpm solve` (exit 0).
- `pnpm exec wrangler deploy` gave Worker version `7dc033f4-500b-483a-bab9-498e0e272e7f`.
- No R2 upload. No new model files.

## Live checks (real Chrome, headed, https://no-one-here.rocknarayan.workers.dev)

Script: `/tmp/landing-live/live.mjs`. Results: `/tmp/landing-live-shots/live-1366x768.json`, `live-3840x2160.json`.

| Check | 1366x768 | 3840x2160 |
|---|---|---|
| Home page status | 200 | 200 |
| COOP / COEP | same-origin / require-corp | same-origin / require-corp |
| crossOriginIsolated | true | true |
| Landing shows first, installer not yet there | yes | yes |
| START button present | yes | yes |
| Click START reaches installer, landing gone | yes | yes |
| Enter reaches installer, landing gone | yes | yes |
| Sections WHAT IT IS / HOW TO PLAY / WHAT YOU NEED / HONEST LIMITS | all 4 | all 4 |
| Relay code, 9-digit run, or any 3-digit group in page text | none | none |
| Origins requested (landing and installer start) | only no-one-here.rocknarayan.workers.dev | same |
| Tab (12 presses) | README link, START, document body, repeat | same |
| Shift+Tab stays on landing | yes | yes |

Tab note: the cycle is README link, START, then the document body (the wrap point), then again. No menu button or pane behind the landing took focus. My script's `tabAllInside` flag reads false only because the body is not inside `.landing`.

Screenshots: `/tmp/landing-live-shots/` (`1366x768-landing.png`, `1366x768-installer.png`, `3840x2160-landing.png`, `3840x2160-installer.png`).

One flake: the first 3840x2160 run timed out waiting for `.landing`. A debug run and a rerun both passed. Cause not found.

## Not run

- Real speakers and microphone.
- Browsers other than Chrome.
- Full WebGPU play-through (the installer was only watched for 3 s after START).
- Model download to completion; sound after DIAL.
- The real 0.9 GB figure was not compared with the manifest.

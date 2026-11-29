# Deploy report: final (2026-11-29)

Deployed `main` at `4b7ba6c` (PR #48 on top of #43 to #47) with `pnpm build` and `pnpm exec wrangler deploy`. Worker version id `e4eb6d3f-65c6-495c-b347-ab197e06716b`. URL: https://no-one-here.rocknarayan.workers.dev. Earlier reports: `docs/deploy-report.md`, `docs/deploy-report-mic-voice.md`.

## Pre-deploy (worktree from `origin/main`)

| Step | Result |
|---|---|
| `pnpm install --frozen-lockfile`, `pnpm tsc`, `pnpm lint` | clean |
| `pnpm test` | 780 passed, 1 skipped (54 files) |
| `pnpm solve` | exit 0 |
| `pnpm build`, `pnpm check-asset-size` | ok, no file over 25 MiB |
| `wrangler deploy` | 6 assets uploaded, R2 untouched (all R2 uploads were done by the owner earlier) |

## Live checks

| Check | Result |
|---|---|
| `/` | 200, COOP `same-origin`, COEP `require-corp`, `crossOriginIsolated` true (Chrome, both sizes) |
| `/audio-pack.json` | equals the repo file |
| Audio pack files from the live site (curl) | 73 of 73: status 200, size and SHA-256 match. Includes `1cd177d732e73333.ulaw` (36000 bytes, the voice "you called.") |
| Foreign origins | none, at both sizes |

Real Chrome (headed, WebGPU flags), fake mic `/tmp/dial.wav`, one full run at each of 1366x768 and 3840x2160 (about 220 s after the comms box showed). Script: `/tmp/deploy-final-live/live.mjs`. Screenshots and JSON: `/tmp/deploy-final-shots/` (not committed).

| Check | 1366x768 | 3840x2160 |
|---|---|---|
| Mic labels seen | `mic off`, `mic: connecting... voice files loading`, `mic on -- listening`, `mic paused -- they are talking` | same |
| Hint strip | torch042, `new mail -- open INBOX`, spectre, `all digits in. press DIAL.` | same |
| Contact text vs voice start | every live line appeared 0 to 70 ms after its voice buffer started; none before. The four backlog lines at the start are history and have no voice. | same pattern |
| Idle level between lines (no voice start within -0.5 s to +4 s, after the first voice) | max -200 dBFS (1305 samples); peak while a line plays -13.7 | max -200 dBFS (1371 samples) |
| Audio pack files fetched by the browser | 7 | 7 |
| First replies seen | torch042: `who is this?`, `we've been waiting.`, `torch042, mate. you know me.`; spectre: `ask where it's kept. once.`. No instruction words ("lowers" or similar) in any line. | same |
| Turn lock | one watchdog release at 87.9 s: `turn lock: released a hold on torch042 (stalled)` | one at 90.7 s |

Extra run at 1366x768 that pressed DIAL (`/tmp/deploy-final-live/dial.mjs`, `dial2.mjs`): the voice reveal played (`zero eight six... you're the one who called.` and four more lines), `the-voice is talking. wait.` showed. Typed replies afterwards got no reply (the game is at its end).

## Findings

- **Turn lock stall.** The 30 s watchdog still fires once per run, in the long torch042 line (`hold on. the line's breaking up. Ledger, Operations Log...`) at about 58 s to 88 s. The text appears at once and its voice starts later. The longest gap between two contact lines was 36 s (1366x768) and 35 s (3840x2160). No hold lasted over 40 s, so the 40 s limit holds, but the 30 s watchdog is still what ends this stall. The cause of the stall is not found in this run.
- **Pack size.** 73 pack files, not 70 as in the first deploy report (PR #45 and #48 added clips).

## Not run / not verified

- The voice's first reply `you called.` was not seen in the browser. The game reached the voice only through the DIAL reveal, whose first line is the authored reveal text. `you called.` is covered by `shell/app/bridge.test.ts` (lines 74 and 78), and its clip is live and hash-correct.
- Hearing audio on a real speaker, and a real microphone. The idle level comes from a Web Audio analyser tap, not a room mic.
- Idle level after DIAL (dial tones play then; not measured as idle).
- Browsers other than Chrome, Safari, Firefox, mobile, offline replay.
- New tests were not re-run against old code to show they fail (no code changed in this PR).

# Deploy report: noise, voice-sync and mic release (2026-11-29)

Deployed `main` at `e74d32c` (PRs #39, #40, #41, #42) with `pnpm build` and `wrangler deploy`. Worker version id `dcdd8347-7624-4cdd-acef-12fbd6920c25`. URL: https://no-one-here.rocknarayan.workers.dev. Accounts stay off (no secrets). The previous deploy is in `docs/deploy-report.md` (PR #38).

## Pre-deploy checks (worktree from `origin/main`)

| Step | Result |
|---|---|
| `pnpm install --frozen-lockfile` | ok |
| `pnpm tsc`, `pnpm lint` | clean |
| `pnpm test` | 765 passed, 1 skipped (54 files) |
| `pnpm solve` | exit 0 |
| `pnpm build` | ok |
| `pnpm check-asset-size` | pass |
| `pnpm check-hashes --dir <.cache/weights>` | 103 manifest entries verified. Without `--dir` the audio pack files are missing from a fresh worktree (they are not in git). |
| `wrangler deploy` | 5 assets uploaded (R2 untouched, no model or audio file changed) |

## Live checks

Real Chrome (headed, WebGPU flags), fake mic `/tmp/dial.wav` (`--use-file-for-fake-audio-capture`), 150 s run after the comms box showed. Same result at 1366x768 and 3840x2160. Screenshots: `/tmp/deploy-live-shots/` (not committed).

| Check | Result |
|---|---|
| `/` headers | COOP `same-origin`, COEP `require-corp`, `crossOriginIsolated` true |
| `[ MIC ]` button | present, enabled, before any click |
| Mic labels seen | `mic off`, `mic: connecting… voice files loading`, `mic on — listening`, `mic paused — they are talking` |
| Hint strip (in order) | `reply to torch042: type your name, or press [ MIC ]`, `... type your name. mic is loading.`, `... type your name, or speak`, `torch042 is talking. wait.`, `new mail — open INBOX`, `spectre is talking. wait.`, `all digits in. press DIAL.` |
| Text vs voice | Every contact line from the third on appeared 1 to 993 ms after its voice buffer started at 1366x768 (1 to 433 ms at 3840x2160). None appeared before. |
| First two contact lines | `who is this?` and `we've been waiting.` appeared with no voice start. Voice files were still loading, so these two were text only. |
| Idle level between lines | Samples outside 4 s after any voice start: max -200 dBFS (1366x768, 825 samples) and -110.5 dBFS (3840x2160, 830 samples). Below -60. Peak while a line plays: about -13 dBFS. |
| Audio pack | Fetched: 5 files (`71a4d5330a1f8a22`, `ffeeac44f24388f9`, `5e3d4db92c5b25d5`, `617e72d4728f6146`, `23740a29e12a5efd`, all `.ulaw`) at 1366x768, and 5 at 3840x2160. This is the first run where the pack was seen loading in a browser. |
| Foreign origins, failed requests | none |

## Not verified

- Hearing the audio on a real speaker. The idle level is read from a Web Audio analyser tap, not a microphone in the room. The tap sees only nodes connected to the destination.
- Real GPU speed, other browsers, offline replay.
- A voice line stalled in both runs: console `turn lock: released a hold on torch042 (stalled)` at 83.6 s (1366x768) and 76.3 s (3840x2160), the 30 s watchdog. The cause is still open (see the PR #41 report).
- Text-before-voice for the first two lines (voice not ready yet), as above.

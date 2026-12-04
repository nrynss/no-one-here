# Deploy report: landing v2 and playtest bug fixes (#84, #85)

Deployed `origin/main` a08685d as Worker version `b8488c44-e9cc-4384-9187-7b53ec690409` on 2026-12-04, from a fresh worktree. Live site: https://no-one-here.rocknarayan.workers.dev

## Before deploy

`pnpm tsc`, `pnpm lint`, `pnpm build`, `pnpm check-asset-size`, `pnpm solve` all exit 0. `pnpm test`: 1226 passed.

## Live checks (real Chrome, WebGPU flags, fake mic and camera)

| Check | Result |
|---|---|
| Landing at 1366 and 3840, Wakefield and `?case=2` | splash image loaded, `NO ONE HERE` wordmark shown, START visible and inside the viewport, no page scroll, download (about 0.9 GB) and permission text present, text 16 px at 1366 and 32 px at 3840 |
| First line | Night Desk 12.8 s, Wakefield 11.2 s at 1366; about 13 s and 11.4 s at 3840 |
| To: stays on the selected contact (Wakefield) | spectre spoke (`[NEW]`), To: stayed torch042 |
| To: stays (Night Desk) | stayed wren19 through the fax and four groups. It moved to tally, then lowtide, only after the previous contact showed offline (`last seen`) |
| Typing to the voice | after BACK TO THE ARCHIVE, To: the-voice, typed line answered by the notice `the line is quiet. CLOSE THE DESK, or stay.`, no contact line (1366) |
| NEED A HINT? at the ending | hint line `CLOSE THE DESK, or stay. nothing else is left.` at 1366 and 3840 |
| After BACK TO THE ARCHIVE | status bar `[ archive open. case closed. ]`, dialer `CASE CLOSED`, no percent (1366 and 3840) |
| Foreign origins | none, every run |

## Observations

- The voice only appears in COMMS after the desk is closed, so "typing to the voice after DIAL" was checked after the ending, on the closed archive.
- The quiet line there says `CLOSE THE DESK, or stay.` although the desk is already closed. Wording only; not fixed here.
- Idle sound: -200 dBFS in one 1366 run. Other runs read -37 to -6 dBFS in the 10 s after the quiet wait, while a voice line may have been playing. Not separated from a voice line.

## Not run

Wakefield typed run to its ending; the quiet line and BACK TO THE ARCHIVE at 3840; real mic and speaker loopback; other browsers; audio pack hash check; check-hashes; R2 upload.

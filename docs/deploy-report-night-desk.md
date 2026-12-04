# Deploy report: Episode 2, the Night Desk (2026-12-04)

Deployed `origin/main` at `b5cc23a` (PRs #67 to #75) with `pnpm build` and `wrangler deploy` from a fresh worktree `/tmp/ep2deploy`. Worker version id `244bb628-7526-4da4-96c4-80aefbd48fec`. URL: https://no-one-here.rocknarayan.workers.dev. Earlier report: `docs/deploy-report-dial.md`. The owner had already uploaded the 113 Night Desk audio clips to R2. Wrangler used the owner's saved Cloudflare token and account id. No secret was printed.

## Pre-deploy checks

| Step | Result |
|---|---|
| `pnpm install --frozen-lockfile` | ok |
| `pnpm tsc`, `pnpm lint` | clean |
| `pnpm test` | 1174 passed, 2 skipped (70 files) |
| `pnpm build` | ok |
| `pnpm check-asset-size` | no file over 25 MiB |
| `pnpm solve` | exit 0 (prints nothing) |
| `wrangler deploy` | 17 files uploaded, 29 already there |

## Live checks

Real Chrome (`/opt/google/chrome/chrome`, headed, fresh profile per run, WebGPU flags, fake camera and mic devices). Script `/tmp/ep2-live/live.mjs`. Screenshots in `/tmp/ep2-deploy/`. None of these are committed.

| Check | 1366x768 | 3840x2160 |
|---|---|---|
| (a) Default URL: landing, START visible, START runs the installer, first line `evening all. quiet in here tonight.`, dialer `1 OF 3` to `3 OF 3` | pass | pass |
| (b) `?case=2` and `?case=night-desk`: Night Desk (wren19 and tally, `DESK`, `1 OF 4` to `4 OF 4`), first line `quiet one tonight. kettle is on.` | pass, both | pass, both |
| (c) Night Desk pack, `/audio-pack-night-desk.json`: 113 of 113 fetch 200, size and SHA-256 match | pass | pass |
| (g) Wakefield pack, `/audio-pack.json`: 102 of 102 match | pass | pass |
| (d) Typed run reaches four groups, labels `1 OF 4`, `2 OF 4`, `3 OF 4`, `4 OF 4`; digits `620158403977` | pass | pass |
| (d) DIAL: camera feed appears, then `INCOMING` | pass (camera at 56 s, incoming at 74 s) | pass (camera at 69 s, incoming at 92 s) |
| (e) Idle level, 8 s window once no sound for 8 s | max -200 dBFS | max -200 dBFS |
| (f) Requests to other origins | none | none |

## Things seen that are not failures

- A DIAL click is ignored while a contact is talking. The hint then reads `tally is talking. wait.` or `lowtide is talking. wait.`. The first runs clicked too early and found no camera. The final runs clicked only when the hint said `press DIAL` and the level had been silent for 8 s. Clicks before that did nothing (5 to 7 ignored clicks per run).
- The idle level is not silent while spoken lines still play after the hint says `press DIAL`. One run measured a max of -5.9 dBFS in that window. The -200 dBFS figure above is after sound stopped.
- The typed run needs a pause between the first reply and the second line. Sent back to back, the second line was swallowed and the fax cue never came in 400 s.
- Real-model replies are not the scripted ones. After `who is this?`, tally answered `you think you're smart. but i already know where you live.` and the fax cue followed. The first contact line differs from the e2e script (`quiet one tonight. kettle is on.` live).
- The archive pane under the Night Desk shows the Wakefield index (`Index of /wakefield`) until the player opens a page. Not looked into.
- Turn-lock watchdog notice `released a hold on wren19 (too long)` showed in every typed run. Cause not looked into. Earlier reports noted the same.

## Not run or not verified

- Real mic and speaker loopback. Fake devices only.
- Spoken `dial`, `call` and `connect` on the Night Desk.
- ANSWER, the reveal thread, the Escape, Long Night and Unfinished endings live. The live run stopped at `INCOMING`.
- The mail-header time after a reload, and the ring-back sound by ear.
- `pnpm check-hashes` against the six large model files. They are not in the worktree.
- Other browsers, human playtest, offline replay.

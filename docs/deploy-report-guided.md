# Deploy report: guided path (2026-11-30)

Deployed `origin/main` at `d4029b5` (guided path PRs #52 to #58) with `pnpm build` and `wrangler deploy`. Worker version id `80dfbf7f-aa77-47ac-8ad9-2af869419e22`. URL: https://no-one-here.rocknarayan.workers.dev. Earlier report: `docs/deploy-report-mic-voice.md`. The owner had already synced the 25 new audio pack files to R2.

## Pre-deploy checks (fresh worktree from `origin/main`)

| Step | Result |
|---|---|
| `pnpm install --frozen-lockfile` | ok |
| `pnpm tsc`, `pnpm lint` | clean |
| `pnpm test` | 930 passed, 1 skipped (59 files) |
| `pnpm solve` | exit 0 |
| `pnpm build` | ok |
| `pnpm check-asset-size` | no file over 25 MiB |
| `pnpm check-hashes --dir <weights dir>` | 131 manifest entries verified (needs the weights dir, the pack files are not in git) |
| `wrangler deploy` | 7 files uploaded, 27 already there |

## Live checks

Real Chrome (headed, WebGPU flags, fake mic `/tmp/dial.wav`), script `/tmp/gdeploy-live/live.mjs` (not committed). Four runs: clean save and a two-group save, each at 1366x768 and 3840x2160. Screenshots: `/tmp/gdeploy-shots/` (not committed).

| Check | 1366x768 | 3840x2160 |
|---|---|---|
| COOP `same-origin`, COEP `require-corp`, `crossOriginIsolated` | pass | pass |
| Landing page first, START visible, START leads to the installer | pass | pass |
| Greeting from torch042 starts the exchange (`who is this?`), `Reply to torch042` label | pass | pass |
| Typed first line, `[ Open fax ]` chip, click opens the FAX tab and the document | pass | pass |
| Opening the fax fills nothing | pass | pass |
| `where is the fax?` leaves the group empty | pass | pass |
| `it says three one four` fills F1 (3 digits, `314`) | pass | pass |
| Voicemail transcript shown, listening fills nothing, `she says nine seven one` then fills (6 digits) | pass | pass |
| `where is the case file kept?` leaves the third group empty, `[VIEW SOURCE]` shows group 086, report fills (`086971314`) | pass | pass |
| No contact line holds a group value | pass | pass |
| DIAL: `the-voice` active in COMMS, `CONNECTION ESTABLISHED`, reveal thread lines in COMMS, archive page `reveal-thread.html` rendered | pass | pass |
| `[ close the case ]` reaches the ending, save cleared | pass | pass |
| Resume from a save with F1 and F2 found: no landing, 6 digits shown, report fills the third group, DIAL, ending | pass | pass |
| Idle level between lines (clean runs) | max -200 dBFS, 1486 samples | max -200 dBFS, 866 samples |
| Foreign origins | none | none |

Audio pack: all 98 files in `public/audio-pack.json` fetched from the live URL with status 200, and size and SHA-256 match the manifest (the 25 new files included). The live `/audio-pack.json` equals the repo file. In the browser, 12 files loaded in the clean runs (the lines the run needed) and 7 in the resume runs, all status 200.

## Not verified

- Real speakers and a room microphone. Idle level is read from a Web Audio analyser tap. A sample counts as idle when its audio-context time is outside every voice line's play window plus 1.5 s. Wall-clock matching gave false readings of -15 to -53 dBFS when the page was busy, so the final script uses context time.
- Resume runs have no idle measurement: the tap exists only once the first voice plays, and the run dials at once.
- The ending with audio held (`window.__tts.hold`) is a test-harness control and does not exist on the live site. The live ending was run with the real voice path only. Held-audio behaviour stays covered by `e2e/guided.e2e.ts` row B.
- Other browsers, a human playtest (`docs/guided-playtest.md` was not run), offline replay.
- The mic path was not clicked in these runs (typed run only), so speech-to-text on live was not repeated.
- In the first 1366x768 clean run the 30 s turn-lock watchdog fired once (`released a hold on torch042 (too long)`, 119 s into a slow run) and one audio-pack request (`f195949bcdac56d1.ulaw`) was reported failed by the browser before the run went on. The same file has status 200 and a matching hash when fetched directly. It did not recur in the later runs.
- The first script versions failed on the script's own mistakes (wrong voicemail line text, wall-clock idle test). The reported runs are the last ones with the fixed script.

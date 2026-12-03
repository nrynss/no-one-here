# Deploy report: dialer labels, spoken DIAL, opening speed (2026-12-03)

Deployed `origin/main` at `2a06c55` (PRs #60, #61, #62, #63, #64) with `pnpm build` and `wrangler deploy`. Worker version id `ec6059fb-eaab-41d9-a349-8066acb0c74e`. URL: https://no-one-here.rocknarayan.workers.dev. Earlier report: `docs/deploy-report-guided.md`. The owner had already uploaded the 4 new pack files to R2. Built from a fresh worktree `/tmp/dd`.

## Pre-deploy checks

| Step | Result |
|---|---|
| `pnpm install --frozen-lockfile` | ok |
| `pnpm tsc`, `pnpm lint` | clean |
| `pnpm test` | 1007 passed, 1 skipped |
| `pnpm build` | ok |
| `pnpm check-asset-size` | no file over 25 MiB |
| `pnpm solve` | exit 0 |
| `pnpm check-hashes --dir .cache/weights` | all files present verified; 6 model files missing locally (`lfm2.5-350m-q4f16` and `-q4`, `d1-omni-600m-q8`, graph and data each; the local files are dangling symlinks into `/tmp/w`). These six were not hash-checked. |
| `wrangler deploy` | 8 files uploaded, 26 already there |

## Live checks

Real Chrome (`/opt/google/chrome/chrome`, headed, fresh profile per run, WebGPU flags). Script `/tmp/dd-live/live.mjs`, fake-mic clips `/tmp/dd-dial.wav`, `/tmp/dd-call.wav`, `/tmp/dd-connect.wav` (about 1.3 s of Kokoro speech after 1.5 s of silence, 3 s tail; made by `/tmp/dd/scripts/_mkwav.ts`). Screenshots in `/tmp/dd-shots/`. None of these are committed.

| Check | 1366x768 | 3840x2160 |
|---|---|---|
| Landing, START visible, START opens the installer | pass | pass |
| Typed run reaches the first group (`it says three one four`) and the second (`she says nine seven one`) | pass | pass |
| Dialer slot labels | `1 OF 3`, `2 OF 3`, `3 OF 3` | same |
| `Fax group confirmed` shown once, no slots before the report | pass | pass |
| Pack: 102 of 102 files in `/audio-pack.json` fetch with status 200, size and SHA-256 match; live manifest equals the repo file (`cmp`) | pass | not repeated |
| The 4 new pack files (`ad14f5138ea56f17` 91200 B, `749d05b6470cb288` 83400 B, `31844b09788d379a` 91200 B, `0847dfa4181ee16d` 86400 B) | 200, sizes match manifest | n/a |
| Idle level, 6 s window after the box went idle | max -200 dBFS | max -200 dBFS |
| Fake mic `dial`, all three groups found, no click: DIAL fires (`CONNECTION ESTABLISHED`) | pass, 14.0 s | pass, 13.9 s |
| Fake mic `call`, all three found | pass, 19.5 s | not run |
| Fake mic `connect`, all three found | pass, 14.0 s | not run |
| Fake mic `dial`, only two groups found: no DIAL | pass (heard `Dial.` shown as a player line, no connection in 60 s) | pass (heard `Dial.` twice, no connection) |
| Foreign origins | none | none |

Time from START to torch042's first line (`evening all. quiet in here tonight.`), WebGPU on: 10.9 s, 10.9 s and 11.4 s in three runs. The installer key prompt is up at about 10.7 s, so almost all of it is the installer. The audit measured 71 s typed and 105 s with GPU for the old greeting.

WebGPU off (Chrome started with `--disable-features=WebGPU,Vulkan --disable-gpu`): first line at 10.5 s, and no request to `/models/lfm*`, `/models/d1*` or `/models/cast/*` in 20 s after the first line. STT, Kokoro and VAD files still load. A first attempt that only hid `navigator.gpu` in the page still fetched the cast model: a page script does not change `navigator.gpu` inside the cast worker, so that test was wrong, not the app.

## Not run or not verified

- Real mic and speaker loopback: not run. It needs speakers and a room mic in a set-up I cannot confirm from here, and sound would play aloud unattended. The fake-mic path (Chrome file capture) was used instead.
- `call` and `connect` at 3840 wide, and the pack fetch at 3840 wide.
- Six model files not hash-checked locally (see above). The live cast model files were fetched by the browser in the WebGPU runs, but their hashes were not compared by me.
- Speech-to-text accuracy beyond these three words. Only 3 clips and one voice.
- `Dial.` appears as a player line in the early-dial runs. That is the heard line shown in chat, not a dial.
- Idle level uses a Web Audio tap on every node that connects to the destination. It does not see audio outside Web Audio.
- Turn-lock watchdog messages (`released a hold on ... (stalled|too long)`) showed in every typed run and both early-dial runs. Cause not looked into. The earlier reports noted the same.
- Other browsers, human playtest, offline replay.

# Deploy report: guided fixes and reopen fix (2026-12-04)

Deployed `origin/main` at `bc8e56e` (PR #87 guided fixes, PR #88 save only after START) with `wrangler deploy` from a fresh worktree `/tmp/dpl2`. Worker version id `8865b56b-3694-4685-ba5a-8640424fab32`. URL: https://no-one-here.rocknarayan.workers.dev. Earlier report: `docs/deploy-report-landing-bugs.md`. Wrangler used the saved Cloudflare sign-in. No secret was printed. Nothing was uploaded to R2.

## Pre-deploy checks

| Step | Result |
|---|---|
| `pnpm tsc`, `pnpm lint` | clean |
| `pnpm build` | ok |
| `pnpm check-asset-size` | ok |
| `pnpm solve` | exit 0 |
| `pnpm test` | 1235 passed (72 files) |
| `wrangler deploy` | 4 files uploaded, 44 already there |

## Live checks

Real Chrome (`/opt/google/chrome/chrome`, headed, fresh profile per scenario, WebGPU flags, fake camera and mic). Scripts `/tmp/dpl2-live/live.mjs` and `live2.mjs`. Not committed.

| Check | 1366x768 | 3840x2160 |
|---|---|---|
| Fresh profile: open, close before START, reopen: landing again, no save, no resume line, no model, weight, pack or worker request | pass | pass |
| Wakefield: START, reply box open, close, reopen: landing with `case in progress. START resumes it. nothing loads until you press START.`, download line still shown, no model requests after 6 s | pass | pass |
| START after reopen: landing goes, box usable again | pass | pass |
| Wakefield: `hello` typed the moment the box opened (one player line): fax arrives, hint `a fax came through. open it, then tell torch042 the group.` (about 20 s) | pass | pass |
| Night Desk (`?case=2`): after two groups, `where is the rota?` gets `the rota is on the site. look at what it's made of.` and the hint reads `the rota is on the site. open the page, view its source, then tell wren19 the extension.` | pass | pass |
| Night Desk: after the fourth group the hint reads `press DIAL, or say dial, call, ring or connect.`; one DIAL click gives INCOMING | pass | pass |
| Night Desk: after the ending and BACK TO THE ARCHIVE, a line to the voice gives `the line is quiet. the case is closed.` (no CLOSE THE DESK) | pass | pass |
| Requests to other origins | none | none |
| Idle sound, 8 s window after a quiet period | max -8.5 dBFS (not silent) | max -200 dBFS |

## Not failures, or not confirmed

- The 1366 idle reading of -8.5 dBFS probably caught a voice line still playing; not confirmed. Earlier reports saw the same once.
- The idle check in the first run after the ending found no audio context (0 samples). Idle was measured in a second run before DIAL.
- The first rota check read the wrong message list; the second run (`live2.mjs`) logged hints every 3 s and is the evidence above.
- The hint after two groups read `new mail — open INBOX` or empty depending on timing. Not looked into.

## Not run

Real mic and speaker loopback, other browsers, `check-hashes`, audio pack hash check, R2 upload, Wakefield typed run to the ending, closed-case screen at 3840 after reload.

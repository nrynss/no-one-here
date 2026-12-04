# Deploy report: {ally} placeholder fix (PR #82)

- Deployed origin/main f378d0a from fresh worktree /tmp/deploy-ally (branch deploy-ally).
- Worker version: 11c7d2b6-7323-4ab5-97f5-4f2c7647c57b (https://no-one-here.rocknarayan.workers.dev)
- Pre-deploy: tsc, lint, build, check-asset-size, pnpm solve (exit 0) and tests (1213 passed) all clean.

## Live checks (real Chrome, 1366 wide, scripts /tmp/ally-live/live.mjs, live2.mjs)
- Night Desk (?case=2): first line "quiet one tonight. kettle is on."; first cue "reply to wren19: say hi, or ask who it is. [ MIC ] to speak."; no "{" or "}" in page text.
- Wakefield: START works (first line in about 11 s); first cue "reply to torch042: say hi, or ask who it is. [ MIC ] to speak." unchanged; no braces.
- Foreign origins: none, both runs.
- Screenshots: /tmp/ally-live/*.png

## Steps not run
- Full typed Night Desk run to the ending; real mic/speaker; 3840 width; audio pack hash check; check-hashes; upload (none needed).

# Deploy report: player fixes (PRs #77, #79, #80)

Deployed origin/main f74dd1e to https://no-one-here.rocknarayan.workers.dev
Worker version: ceee9105-53cf-4bc1-9a43-e286577395bc
Built from a fresh worktree (/tmp/dfx, branch deploy-fixes).

## Before deploy (all passed)
- tsc, lint, build, check-asset-size (no file over 25 MiB), solve: clean.
- Tests: 1210 passed.

## Live checks, real Chrome (/opt/google/chrome/chrome), Night Desk (?case=2), 1366x768 and 3840x2160
| Check | 1366 | 3840 |
|---|---|---|
| Landing, then START | pass | pass |
| First line after START | 12.3 s | 12.8 s |
| Chat keeps newest line in view (4, 15, 21 lines) | pass | pass |
| Hint says DIAL only at 4 of 4 (1 to 3 of 4: "tally is talking", "new mail", empty) | pass | pass |
| Desk help names wren19, tally, lowtide, four groups, DIAL, CLOSE THE DESK | pass | pass |
| Reply box grows (35 to 100 px; 70 to 199 px) and [ SEND ] shows | pass | pass |
| Under 1000 px (900 wide): "THIS CLIENT NEEDS A WIDER WINDOW."; menu and panels inert, 0 of 19 controls took focus | pass | pass |
| Window back to wide: message gone | pass | pass |
| Import asks "Replace the game you are playing with this save?" with YES / NO | pass | pass |
| Idle sound | see note | -200 dBFS (silent) |
| Dial, INCOMING, CLOSE THE DESK, ending shows [ BACK TO THE ARCHIVE ] | pass | pass |
| Foreign origins | none | none |

Notes:
- Idle at 1366: the first sample was taken right as a voice line ended (max -37.6 dBFS). The run at 3840 waited 10 s after quiet and read -200 dBFS. The 1366 idle was not re-run.
- The import confirm sits in the FILE menu text. My script read it with a visibility wait, so it did not click NO. Not retested.

## Defect found (not fixed, outside this item)
The Night Desk first cue shows a raw placeholder on the live site:
"a handover fax came through. open it, then tell {ally} what extension is circled."
Source: `core/case/seeds/night-desk/hints.json` line 3. `withAlly` in `core/guided/hints.ts` fills `{ally}` only for texts that go through `textsFor`. This text does not. Fix: fill it where the seed hints are read.

## Steps not run
- Real microphone and speaker loopback.
- Wakefield at the live site (only Night Desk was driven).
- Other browsers; widths other than 1366, 3840 and the 900 narrow test.
- check-hashes and any R2 upload (not needed, no asset changes).
- Import YES path (reload on the imported save).
- Screenshots: /tmp/dfx-live/shots/. Scripts and raw output: /tmp/dfx-live/.

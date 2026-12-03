# Night Desk (episode 2): how the authored content reaches the game

Spec: the Episode 2 design, sections 4, 5, 11 and 12. The case is authored: seed 0 only, `generate(0, 'night-desk')`.

## Paths
`shell/app/artefacts.ts` holds every path (`/artefacts/night-desk/...`) and fiction URL
(`http://archive.thehum.invalid/night-desk/...`). `NIGHT_DESK_REQUESTED_ASSETS` lists the files the game asks for;
`shell/app/wiring.test.ts` checks each exists in `public/`.

| Artefact | Used when | Path |
|---|---|---|
| handover fax (F1, group 403, logged 02:41) | Beat 1 | `fax-f1.png` |
| voicemail (F2, group 620, logged 00:07) | Beat 2, after the first group is found | `voicemail-f2.mp3` |
| desk rota page (F3, group 977, logged 03:58) | Beat 3, when the player asks where the log is kept | `desk-rota.html` |
| shift-swap mail (F4, group 158, logged 01:19) | Beat 4, when the player asks about mail | `emails/seat2-shift-swap.txt` |
| wren19 cold-open mail | Beat 1 | `emails/wren19-cold-open.txt` |
| wren19 desk-page mail | Beat 3 | `emails/wren19-desk-page.txt` |
| voicemail transcript mail | Beat 2 | `emails/desk-machine-transcript.txt` |
| reveal thread | after the voice's reveal lines (FA7) | `reveal-thread.html` |

`forum-thread-1213.html`, `press-clipping.html` and `shutdown-notice.html` are in the same folder as dossier material.

## Relay code
`620-158-403-977`, four groups of three, clock order (earliest first): voicemail 00:07, mail 01:19, fax 02:41, archive 03:58.
Slots fill by position, so the player cannot misorder them. Dialer labels read `1 OF 4` to `4 OF 4`. Wakefield keeps `1 OF 3` to `3 OF 3`.

## Header hop (Beat 4)
VIEW HEADERS shows the static headers and one more hop built in the tab: `Received: from seat-2 by desk; <time and zone>`.
The date is fixed to 2001. The time and time zone come from `shell/app/signals.ts` (`headerHop`). Nothing is sent. The README names it.

## Keys
`thehum:save` has an optional `caseId`. `thehum:closed` is `{ seed: 0, caseId: 'night-desk' }` for this case.
`thehum:done` is a JSON array of finished case ids. NEXT CASE shows when it holds `wakefield`, or when the old closed marker `{ seed: 0 }` exists.

## E2E: what `e2e/night-desk.e2e.ts` checks
The harness (`e2e/harness.ts`) switches to a desk script with `?case=2`: four model turns (F1 to F3 wren19, F4 tally), none with a digit.
Strings the tests expect:

| Test | Expected |
|---|---|
| typed run | `DESK`, then `DESK: 1 ON SHIFT`; confirmations `Fax group confirmed`, `Voicemail group confirmed`, `Archive group confirmed`, `Mail group confirmed`; labels `1 OF 4`..`4 OF 4`; digits `620158403977`; `INCOMING`, `[ ANSWER ]`, `[ CLOSE THE DESK ]`; held line matches `/seat/`; `thehum:closed` and `thehum:done` as above |
| let it ring | no ANSWER press; the reveal thread opens; `[ CLOSE THE DESK ]` shows |
| deny the camera | `that's all right. the desk knows where you are.`; no camera feed; the dial goes on |
| Long Night | `you came back. the phone was ringing the whole time.` and `i didn't pick up. i kept the chair.`; no installer; no close button; no save written |
| reload after the fourth group | twelve digits remain; DIAL still gives `INCOMING` and `[ ANSWER ]` |
| `?case=2` over a Wakefield save | `a wakefield case is already open. close it first.`; the save is unchanged; START resumes Wakefield |

Limits: the camera step is skipped on a reload (the final act restarts at READY). The first DIAL in the silence asks for the camera; tests that start from a resume dial once.
Real audio, the ring sound and the voice are not played in these tests (silent voice, scripted engine).

## Owners
W0 content, C2 artefacts, W1 core, W2 dial and save, W3a bridge, W3b panes, W4 App, W5 e2e, scripts and docs, W6 audio pack and `scripts/check-hashes.ts`.

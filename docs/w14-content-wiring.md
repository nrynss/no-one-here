# W14: how the authored WAKEFIELD content reaches the game

## One place for paths
`shell/app/artefacts.ts` holds every artefact path (`/artefacts/wakefield/...`) and fiction URL
(`http://archive.thehum.invalid/wakefield/...`). `fictionToAsset()` turns the second into the first, so the
archive pane fetches the real file. `shell/app/wiring.test.ts` checks each requested file exists in `public/`,
passes `isAssetPath`, and loads in the sandboxed frame; it also fails if any source under `shell/` hardcodes `/artefacts/`.

| Artefact | Used when | Path |
|---|---|---|
| fax F1 scan | F1 unlocks (inbox fax) | `fax-f1.png` |
| archive page F3 | F3 unlocks (archive pane) | `case-files-f3.html` |
| voicemail F2 | F2 unlocks | `voicemail-f2.mp3` |
| reveal thread | after the voice's reveal lines (Beat 9) | `reveal-thread.html` |
| torch042 cold-open email | Beat 2 starts | `emails/torch042-cold-open.txt` |
| torch042 site-pointer email | F1 unlocks | `emails/torch042-site-pointer.txt` |

Only seed 0 (WAKEFIELD) has authored files. Other seeds get a text-only fax and a dead archive link, never WAKEFIELD's image.

## Voicemail (F2)
`shell/app/voicemail.ts`. When F2 unlocks for seed 0 the mp3 plays on the shared audio context (one same-origin GET,
no cookies). The transcript (digits spelled out) is also put in the inbox, so the clue works without sound. The
resume path restores the transcript but does not replay the sound. Limit: the contact's own spoken F2 line (Kokoro) can
overlap the recording; nothing queues them.

## Echo
`GameCore.scheduleEcho` uses `wakefieldEcho` (same-class one-word swap). Null return: nothing is queued and the beat is
not marked done, so the next player line gets another try. A player who never types an echoable line gets no echo; nothing
else waits on it (bible beat 5 is flavour, not progress). Lines holding digits are never echoed, so a typed relay group
cannot reach the model through the echo. `core/contracts/echo.ts` (`mutateEcho`) is deleted.

## Cards: one source
`core/case/seeds/wakefield/cards/<handle>.md`. The game bundles them (`shell/app/cards.ts`); `scripts/eval-gate.ts` reads
the same files from disk; `scripts/eval-gate.test.ts` fails if they differ or the gate carries its own copy. A random
seed's contact gets the role's card with its handle swapped in (`resolveCard`). The 120-LFM-token limit is enforced by
`core/case/seeds/wakefield/content.test.ts`.

## Voices
`seeds/wakefield/voices.json` is read by `generator.ts` (`voiceForRole`); the voice ids are no longer hardcoded there.

## Endings
`shell/app/endings.ts` bundles `endings/*.txt`. Escape: lines before the last blank line show while the screen dims; the
last line is the one that holds. Long Night: the text is the voice's opening line on reopen. Unfinished has no text.

## Dossier
The reading-background pages stay inline in `shell/reading/dossier.ts` (no request while the weights restore). Its forum
thread is served at the artefact's own path, and a test checks the inline text equals `forum-thread-0417.html`. The other
artefact files (press clipping, shutdown notice, chat logs) are not loaded by the game; the dossier's inline emails and
logs carry the same text.

## Deploy note
The Worker serves `/artefacts/*` from R2 only. `public/artefacts/` must be synced to R2 under `artefacts/` or the files 404 in production.

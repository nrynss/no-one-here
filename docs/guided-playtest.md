# Guided path: human playtest

One new player, no help. Record the screen and the voice. 30 to 45 minutes.
Run it with 3 players first. One of them plays with the audio off.

Tell the player: "This is a game. I will not help. Think out loud. When you finish, explain what you found."

## Script

1. **Landing.** Ask: "What do you think this game wants from you?" Note whether they saw the size and permission lines.
2. **Installer, background reading.** Note the idle time before the first reply.
3. **Beat 1.** Does the first typed line start the conversation? Note what they typed.
4. **First lead (fax).** Note the time from "have a look at the fax" to the document open. Note whether they used the `[ Open fax ]` chip.
5. **First group.** The moment digits appear in the dialer, stop and ask exactly:

   **"What did you do to earn those digits?"**

   Write the answer word for word. Pass: they name reading the fax and telling the contact.
6. **Voicemail.** Note whether they found the transcript, and who they told.
7. **Archive.** Note whether they found `[VIEW SOURCE]` unaided. Note whether they used `[ NEED A HINT? ]`, and which rung.
8. **Dial, reveal, close.** After the last line, ask exactly:

   **"Where did you see the reveal?"**

   Pass: they name the voice in COMMS or the archive thread.
9. **In their own words.** Ask them to explain the case: who vanished, what the three items were, what the number was for. Pass: they mention the fax, the voicemail and the page source, and that the code was "a call".
10. **Success.** They finished without a walkthrough, both questions passed, and no stuck period lasted over 3 minutes. A stuck period over 3 minutes names the beat to fix.

## What to write down

| Item | Where |
|---|---|
| Player's first typed line | step 3 |
| Seconds from fax cue to fax open | step 4 |
| Answer to "What did you do to earn those digits?" | step 5 |
| Hint rungs used | step 7 |
| Answer to "Where did you see the reveal?" | step 8 |
| Longest stuck period, and the beat | step 10 |

The automated matrix (`pnpm e2e`, `e2e/guided.e2e.ts`) covers the mechanics. This script covers what a person understands.

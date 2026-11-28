# Horror tone: the nine rules

Source of truth: `kiroween-fiction-bible.md` Part 2. The rules below are copied verbatim. Each has a **Cast engine** note that says what it means for the protocol (`cast/protocol.ts`, `cast/harness.ts`, `core/contracts`).

Architecture rule that holds for all nine: progress never depends on model quality. The deterministic parser and unlock contracts own every reveal. The model is voice only.

1. **Dread, not gore.** No on-screen violence, no blood, no viscera, no jump-scare stingers. The horror is *architectural* (the interface lies to you) and *personal* (it echoes you), never visceral.
   - Cast engine: contact strings pass the filter in `core/filter`. Cards carry no gore words. No sound stinger in the shell.

2. **Contact, not chase.** Nothing ever pursues the player. Things *wait*. Things *watch*. The horror is **being noticed** and **being anticipated**, the dread of "it's been waiting" rather than "it's coming."
   - Cast engine: contacts never threaten or give chase. The scheduler sends the first message. The player's silence is allowed to last.

3. **Absence is horror.** The scariest moment is a silence, a cut-off sentence, an account that was online and is now not. Economy: **one scare per beat**, and long cold silences are scarier than constant noise.
   - Cast engine: the `maxTokens` cut (60) and mid-sentence stops are features. A beat holds one scare. Presence changes (online to offline) are protocol events, not model text.

4. **The 2 a.m. rule.** The fiction runs on its own late-night clock. The game initiates contacts at its own hours regardless of when you play. Latency is suspense: the *"X is typing…"* cursor stutters before the wrong answer lands.
   - Cast engine: the scheduler decides when a contact speaks, from the case clock, not the wall clock. The typing indicator starts before the first token and may wait. Generation time is never hidden.

5. **Fictional victims only.** The vanished community are fictional characters. Never real people, never real events.
   - Cast engine: handles and names come from the case seed. The denylist and URL rules in `core/filter` block real brands, phone numbers and addresses.

6. **The game always knows; the README tells the truth.** In-fiction the game pretends: it claims to know where you are, what you're doing and who you are, whether or not it has the data. The honesty lives outside the fiction: the README and the in-game honest-limits notice say exactly what is really read, and the code does only that.
   - Cast engine: signal facts reach a card only as coarse values from the shell. Missing values are invented from the session seed. The model never receives a real address, coordinate or name. Nothing leaves the tab (see `scripts/off-origin.ts`).

7. **The inversion.** The deepest beat is the reveal: the player thought they were talking to the dead; the dead thought the player was the simulation. The engine has been learning from players all along.
   - Cast engine: no contact says the reveal early. The reveal text is authored (`G14`), released by an unlock contract, and the echo beat swaps one word of the player's own input before that.

8. **Wrong leads mislead, never deadlock.** A hallucinated or false "clue" can waste a turn, but a fallback always delivers the real fragment within N turns. The player is **always one step from trapped, never actually trapped** — solvability is the handhold through the dark.
   - Cast engine: only `authorisedFragment` may carry a fragment value. The model cannot grant progress. spectre's fallback nudge fires after N turns. `pnpm solve` proves every seed solvable against the mock engine.

9. **The consent trap is the deepest scare.** The only real-world data the game asks for is a location the player *chooses* to grant. Both answers are scary: granting feeds it a coarse truth; denying gets the same certainty, bluffed. **The game always knows** — it pretends when it doesn't, and the README says so. Coarse always: never a real address.
   - Cast engine: a grant and a denial both produce a protocol event (`denyPermission` for the bluff). Both lead to the same next beat. Place names resolve locally from `public/geo.bin` and are rounded to about 1 km.

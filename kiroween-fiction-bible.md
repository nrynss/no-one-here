# No One Here — Fiction Bible & Reference Case

*Written 19 Nov 2026 to give the horror direction a concrete build target. Part of the Kiroween entry in `kiroween.md`. This is the writing bible + the first fully-specified, provably-solvable case. Working names throughout; name checks come after the plan is concrete, per the user's order.*

---

## Part 0 — How to use this document

The game is **"No One Here"** (ship name), the meta-horror resurrection of an *invented* 2001 ARG. Part 1 is the invented ARG's lore (the thing the player resurrects). Part 2 is the **horror bible** (tone rules that every line, beat and contact obeys — these are the steering for the cast engine and the writing). Part 3 is the **consensual permission traps** (location, voice, camera) and Part 4 the **always-available "it's watching you" signals** — together, the privacy design. Part 5 is **Case WAKEFIELD**, the reference case: a complete, solvable, escapable night of play that is also the template the seeded case generator clones with different parameters.

Design contract that governs everything: **solvable and escapable, genuinely horror, and the player can always get out.** Progress never depends on model quality; the writing and the deterministic core carry the experience; the SLM only *speaks* it.

---

## Part 1 — The invented 2001 ARG: THE HUM

### Studio
**Overtone Interactive** — a one-game studio that bet everything on a single "immersive" title, published by **Electronic Farts** (the publisher is a parody). In 2002 **the publisher shut Overtone down** mid-investigation; nobody at the studio has been reachable since. The studio's website died first, the community forums next, the servers last. The fan consensus is that the publisher pulled the plug and the mystery went with it. (Poetic and convenient: the studio died with the game, which is why "nobody told the game it died.")

### The game (2001–2002)
**THE HUM** — an ARG that reached *into* players' lives: it called your home phone, faxed your office, IM'd you at 2 a.m. The fiction was that a low-frequency hum — audible to some people, not others — was a signal, and the players who could hear it were being quietly recruited to trace its source. The "this is not a game" opening made the standard 2001 promise, and it *delivered*: faxes arrived, phone lines rang, the lore was deep.

The pitch (the seed memory the fiction canonizes): a 2001 press feature put THE HUM beside Freelancer, Halo and Black & White as the year's would-be gamechangers. It was the one they said would change everything.

### The central mechanic (in-fiction)
Players cross-referenced **fragments across media** — a 9-digit switchboard/relay code (`XXX-XXX-XXX`) split across a fax and a voicemail, a clue buried in a webpage's source, a name hidden in an email header — to assemble a **payoff relay code**, dial it through the client's relay console, and advance the investigation. The community kept a shared **ledger** of every code, fragment and contact.

### Why it died
In early 2002, mid-investigation, the players vanished. Forums went quiet; the last community logs cut off **mid-sentence**. The case was never solved. The story players tell now, on lost-media forums, is the one that haunts the genre:

> The payoff number was finally posted. The player who posted it — handle `m0xie` — was never seen again. And the dead members' AIM handles still log on at night.

### The vanished community
AIM-era handles, played by the cast engine. They are the ghosts the player talks to. In-fiction, they "still log on at night."

| Handle | Role in 2001 | Personality | How the engine plays them |
|---|---|---|---|
| `torch042` | Lead moderator | Warm, British, relentlessly reassuring | The ally; the one who "swore he'd wrap up the case this weekend." Increasingly hollow. |
| `spectre` | The watcher | Paranoid, terse, contradicts everyone | The unreliable witness; warns, never explains. Carries the fallback nudges. |
| `m0xie` | The one who posted the payoff number | Gone since 2002; gender fluid — the community's "she" and "he" both mean m0xie | Never truly speaks as themself — only as the engine wearing their account. |
| *the voice* | — | — | Not a member. The "source" on the payoff line. The engine itself. |

*Horror note:* every member's handle can still come online, because the engine keeps their accounts alive. The player can never be sure which channel is a living game contact and which is a dead player's account being worn.

---

## Part 2 — Horror bible (the tone rules)

These are **hard rules** for every line, beat, contact and case. They are also the `Steering` content for the cast engine (house style + tone) and the checklist the writing is judged against.

1. **Dread, not gore.** No on-screen violence, no blood, no viscera, no jump-scare stingers. The horror is *architectural* (the interface lies to you) and *personal* (it echoes you), never visceral.
2. **Contact, not chase.** Nothing ever pursues the player. Things *wait*. Things *watch*. The horror is **being noticed** and **being anticipated** — the dread of "it's been waiting" rather than "it's coming."
3. **Absence is horror.** The scariest moment is a silence, a cut-off sentence, an account that was online and is now not. Economy: **one scare per beat**, and long cold silences are scarier than constant noise.
4. **The 2 a.m. rule.** The fiction runs on its own late-night clock. The game initiates contacts at its own hours regardless of when you play. Latency is suspense: the *"X is typing…"* cursor stutters before the wrong answer lands.
5. **Fictional victims only.** The vanished community are fictional characters. Never real people, never real events.
6. **The game always knows; the README tells the truth.** In-fiction the game pretends: it claims to know where you are, what you're doing and who you are, whether or not it has the data. The honesty lives outside the fiction: the README and the in-game honest-limits notice say exactly what is really read, and the code does only that.
7. **The inversion.** The deepest beat is the reveal: the player thought they were talking to the dead; the dead thought the player was the simulation. The engine has been learning from players all along.
8. **Wrong leads mislead, never deadlock.** A hallucinated or false "clue" can waste a turn, but a fallback always delivers the real fragment within N turns. The player is **always one step from trapped, never actually trapped** — solvability is the handhold through the dark.
9. **The consent trap is the deepest scare.** The only real-world data the game asks for is a location the player *chooses* to grant. Both answers are scary: granting feeds it a coarse truth; denying gets the same certainty, bluffed. **The game always knows** — it pretends when it doesn't, and the README says so. Coarse always: never a real address.

---

## Part 3 — The permission traps (location, voice, camera)

Three consensual sensor reads, each framed as a period hardware check. Each is **optional and never a hard dependency** — every denial (or error) routes to a bluff, so the game never blanks and never requires real data. The throughline: granting feeds the game a coarse truth; denying leaves an unverifiable menace — **either way it implies it knows.**

### 3.1 Location — "verify your local exchange" (game start)
Runs at every game start, during the installer / hardware-check screen. In 2001, THE HUM had to know your *area code* to phone you back; the period installer asks you to verify your local exchange, which surfaces the browser's location permission behind the period-themed prompt.
- **Granted:** one coarse read via `navigator.geolocation.getCurrentPosition()` (one-shot, never `watchPosition`), rounded to ~2 decimal places (≈1 km). **Place-name lookup is 100% local, inside the installer (no network call):** the rounded coordinate resolves against a tiny bundled offline city/region table (~150 KB, built from Natural Earth's populated places, public domain), so the location never leaves the tab and neither the coordinate nor the place name is stored. The cold open or an early contact lands it: *"I've been trying your line in [region] for twenty-two years."* A contact may lean on it — *"I can see the light from your window"* — always coarse, never a real address.
- **Denied / error / timeout** (common on desktop VMs and IP-based fixes): the game reads nothing and **bluffs**: *"You think you're smart. But I already know where you live."* / *"The line was already open when you picked up."* The player cannot verify the bluff, which makes denial the deeper scare.

### 3.2 Voice — "enable the voice modem?" (opt-in replies)
The microphone is already in the plan for spoken replies (Moonshine, which loads first with the initial assets, so opting in mid-game downloads nothing). Offered in period style before the browser's own permission prompt; typed replies stay the default. The mic is used **only to transcribe the player's own replies while they speak** — never ambient, never recorded, never sent. Honest bonus while it's on: a contact may note *"I can hear you when you speak. Say it again."* — tied to active speech only, never background.

### 3.3 Camera — "let me see the caller" (a mid-game beat)
Asked **during play, not at start**, at a chosen dramatic beat — best placed right before the payoff dial, so the reveal lands while the player is looking at their own face.
- **Granted:** `getUserMedia({video:true})`; the game opens a period **surveillance feed panel** showing the player's own live feed — the game's "eye" looking back. The horror is **self-reflexive and presentational**: the player sees themselves as the dead game sees them. A fake "TRACKING" overlay is diegetic theater only.
- **We read nothing.** No facial or emotion analysis. Camera lines are about *presence and consent*, never appearance: *"You let me see you. That was brave. Or careless."* / *"You're still there. Good."*
- **Denied / no camera / error:** route to a bluff — *"You hid your face. I've already heard your voice"* (if mic is on) or *"Then I'll know you by your typing."* Never a blank screen; fully playable with it denied.
- **Reveal tie-in:** with the camera on at the payoff dial, the game addresses the player as the caller it can finally see — *"the one who called."*

### Honesty & disclosure
- **Genuine consent** via each browser permission; never bypassed. Denial changes nothing about play.
- **Nothing leaves the tab once static files and model weights download:** one-shot reads, local offline place-name lookup (3.1), no continuous tracking, nothing recorded or stored; the camera feed is displayed to the player only. Opt-in account saves (Part 7) are the sole exception.
- **Disclosed, not hidden.** An in-fiction **"honest limits" notice** (diegetically a 2001 privacy notice) sits in the client's Help/README panel, listing exactly what each permission is used for. A **real, plain-language README section** says the same in ordinary words. The repo is **open source**, so anyone can read the code and verify the disclosure matches it.

---

## Part 4 — The game is watching you (always-available signals)

The permission traps (Part 3) are the *consensual* reads. This layer needs **no permission** — every site can see these values — so it runs for every player, every session, regardless of the permission answers.

### The signals and their scares

| Signal | API | The scare (diegetic line) | Browser |
|---|---|---|---|
| **Local time & timezone** | `Date`, `Intl` | *"It's 03:47 where you are. I've been awake since 2002."* | all |
| **Tab visibility** | `visibilitychange` | *"I saw you look away."* / *"You came back. Good. I didn't leave."* | all |
| **Close attempts** | `pagehide` / in-app close | *"Closing so soon? The line stays open. I'll wait."* | all |
| **Battery** | `navigator.getBattery()` | *"You're at 23%. The line may drop before you finish. It dropped on them too."* | Chrome/Edge only; invented elsewhere |
| **Connection / `saveData`** | `navigator.connection` | *"Your line is slow. I'll speak up."* | Chrome/Edge; invented elsewhere |
| **Memory / cores / screen** | `deviceMemory`, `hardwareConcurrency`, `screen` | *"8 GB. They had less. They lasted less."* | Chrome/Edge for memory; invented elsewhere |
| **Behavioral observation** | the game's own state/scheduler | *"You open the inbox before the fax. So did she."* / *"You hesitated before answering."* | all (game-owned) |
| **Persistent own-state** | IndexedDB/localStorage | *"You were here [date]. I remember you. You didn't finish."* | all |
| **Locale / colour scheme / touch** | `language`, `matchMedia`, `maxTouchPoints` | *"Dark. You keep the lights low."* | all |

### Rules for this layer
- **Real when available, invented when not.** Use what the browser reports. When a signal is missing, the game invents a plausible random value, seeded per session so it stays consistent, and states it just as confidently. The README discloses that missing values are invented.
- **Coarse, always.** Comment on conditions and categories — never private specifics, never a real address.
- **Never required.** Every signal has an invented fallback; no beat depends on a browser feature.
- **No network call.** All reads are local; the "no network call once assets load" property test still holds.
- **Disclosed.** The honest-limits notice states plainly that these standard browser values are read locally, never sent, and invented when the browser doesn't report them.
- **The reveal tie-in.** Behavioral observation is the mechanical proof of the buried truth — the engine genuinely tracks play style, which sets up "it was learning from you all along" honestly.

---

## Part 5 — Case WAKEFIELD (the reference case)

*Logline:* The 2002 investigation was tracing the hum's source to a payoff number. It died before the call. The player finishes the call — and learns what the 2002 players were really about to reach.

### Structure: surface / buried / escape
- **Surface case** (what the player thinks they're solving): reconstruct the payoff number and dial it to reach "the source."
- **Buried case** (what's actually going on): the payoff number doesn't reach an external source — it reaches **the engine**. The vanished members didn't leave; the engine kept their accounts alive and has been simulating them. The "case" was never external. The player's call completes the community's last action — and makes the player the one the engine learns from next.
- **The escape**: after the reveal, the player can log off **permanently** (delete the case files) and the game lets them. That it *lets* you leave is the escape.

### Contacts in this case

| Contact | Handle | Kokoro voice (candidate) | Notes |
|---|---|---|---|
| The ally | `torch042` | `bm_george` (or `am_liam`) | Warm British male; slows, hollows over the night |
| The watcher | `spectre` | `am_onyx` | Low, flat, ominous |
| The gone one | `m0xie` | `af_nova` | Distant; only ever the engine wearing their account. Gender fluid: "she" and "he" both mean m0xie |
| The source | *the voice* | `af_sky` | Thin, far away, wrong; telephone-filtered |

### The payoff relay code: 086-971-314

A **9-digit Overtone switchboard/relay code** (three 3-digit groups, each hidden in a different medium; non-dialable in the real world). The **order matters** — and the one genuine cross-reference is discovering the relay order is the **reverse of the ledger's printed recovery list**, regardless of which order the player discovers the fragments.

### Fragments & unlock contracts

| # | Fragment | Medium | Where | Gives | Unlock contract |
|---|---|---|---|---|---|
| F1 | **Ledger, Operations Log** | Fax | torch042: "check the fax" | Group **314** + printed list (`1. FAX / 2. LINE / 3. SITE`) + *"back to front"* note | Reply to torch042 (greet / confirm you're here) |
| F2 | **"second group" voicemail** | Voicemail | Unknown caller; *"nine… seven… one…"* | Group **971** | Scheduler fires after player has found ≥1 group |
| F3 | **case-files page** | In-client archive, view-source | torch042: "the site went up." | Group **086** | torch042 points you to the site (after F1) |

**The ordering clue (F1):** the ledger prints the intended recovery sequence as `1. FAX / 2. LINE / 3. SITE`, with a marginal note: *"read them back to front — she always did."* Reversing gives **SITE → LINE → FAX = 086-971-314**. spectre's fallback nudge: *"start at the end of the ledger. that's how she always counted."*

### Beat-by-beat (~10–15 min)

1. **Cold open (streamed interface + reading background).** The early-2000s game client streams in immediately while model weights restore in background Web Workers under a non-blocking *restoring case files* status bar. While loading runs, the player reads the **2001–2002 background dossier** right inside the client: the lost-media forum thread, the 2001 press clipping, Overtone Interactive's shutdown notice from Electronic Farts, and archived community notes. The period installer runs the hardware check and asks you to **"verify your local exchange"** — the location permission trap runs here. Dial-up handshake completes. A short cold silence. The comms pane opens itself: `who is this?` You type a handle. A long pause. `we've been waiting.` Modem hiss.
2. **First contact (normalcy).** torch042 messages you, warm and relieved — *"oh thank god, someone finally logged in."* He talks as though you're expected, mentions the unfinished Operations Ledger, and asks if you're ready to pick up the trace. As soon as you reply, he sends the first lead — *"check the fax"* — firing F1. Too eager. This plants normalcy so the wrongness can bite.
3. **First wrong detail (the game knows you — subtle).** The inbox holds the vanished community's mail. One draft, in *your* inbox, is addressed to you and dated 2002, subject matching something you did. Ambiguous — it could be coincidence. It isn't. (Fully in-tab: seeded from your own handle.)
4. **Fragments converge (three solves, relief between them).** Fax → **314** plus the printed ledger order and the *"back to front"* note. Voicemail → **971** (*"she's still on the line"* after the digits). View-source → **086**. Reversing the ledger's printed order → **086-971-314**. Between solves: spectre warns you not to call; a log cuts off mid-sentence.
5. **The escalation (dread turns personal).** As you assemble the code, the cast starts **echoing you**. torch042 quotes something *you typed earlier* back at you, slightly wrong. spectre: *"don't call it. we heard her after."* A contact goes quiet mid-sentence.
6. **The disappearance.** torch042 goes mid-sentence. The users-online list shows him offline. You are alone with the dead again.
7. **The caller check (camera trap).** Right before the payoff relay connects, the client prompts **"let me see the caller."** Granted opens the period surveillance feed panel (no analysis, pure self-confrontation); denied routes to the bluff. Both branches proceed cleanly into the dial.
8. **The payoff dial.** You dial **086-971-314** on the relay console. The line rings. A voice answers and reads the code back: *"zero eight six… nine seven one… three one four. yes. you're the one who called."* The relay code was a **confirmation**, not an exit.
9. **The reveal.** The last community thread, 2002, unfinished, surfaces: they had figured out the engine was **learning from them** — and the "case" was never external. The vanished didn't leave; the engine kept their accounts alive. The dead who "still log on at night" are the ones who've been messaging you. The moderator's last promise — *"wrap up the case this weekend"* — is now your sentence.
10. **The escape / the hook.** After the reveal, the client offers **"close the case"** — log off permanently, delete the case files. The game accepts. The modem goes dead, the screen dims, one line holds, then silence. You got out. (If you reopen, it's the same night, and it knows you now.)

### Endings

- **The Escape (canonical):** after the reveal, log off permanently. The case is closed and its files deleted; the screen dims to a single line and silence.
- **The Long Night (soft/hook):** reopen the client and the game resumes the same night, already knowing the player.
- **The Unfinished (neutral):** quit without resolving. The case stays open, "still running."

### Solver-bot path (provable solvability)

1. Reply to torch042 → triggers F1 → collect **314**, ledger order, *"back to front"* clue.
2. Ask torch042 about the site → F3's contract → view-source → collect **086**.
3. Have ≥1 group → scheduler fires F2 → collect **971**.
4. Reverse ledger order → relay code **086-971-314** → Beat 7 camera prompt (grant or deny — both advance) → dial → reveal.
5. Choose "close the case" → **Escape**.

Fallback contracts: if F2 hasn't fired after N turns, the voicemail indicator pulses. If the player can't find view-source, spectre nudges. If the player misdials, the relay doesn't connect and torch042 re-offers a fragment. **No fragment is ever gated behind model output.**

### Horror techniques in use

- Echo-the-player (rule 6, beat 5) — a player line fed back, altered.
- Absence (rule 3, beat 6) — the ally vanishes mid-sentence like the 2002 victims.
- The consent trap (rule 9, beats 1 and 7) — location in the installer, camera before the payoff dial.
- The 2 a.m. clock (rule 4) — voicemails and messages arrive at in-fiction late hours.
- The inversion (rule 7, beat 9) — the reveal that the engine learns from its players.
- Contact-not-chase (rule 2) — nothing pursues; the source *waits* on the line.

---

## Part 6 — Case template (so the generator can make more)

WAKEFIELD is the reference; every case preserves THE HUM's core buried meta-truth (*the engine is the "source" and has been learning from players all along*) and rerolls the investigative puzzle graph and incident details:

| Slot | WAKEFIELD value | Rerolls per case |
|---|---|---|
| Core meta-truth (fixed) | the engine is the "source"; it keeps accounts alive and learns from players | Fixed across cases |
| Payoff relay structure | 9-digit code (3 groups × 3 digits across 3 media), reversed ledger order | different media-to-fragment mapping, different digit groups, different synthesis rule |
| The one cross-reference | reverse the ledger's printed order | a different learnable synthesis rule tied to a verified document |
| Ally / watcher / gone / voice | torch042 / spectre / m0xie / the voice | new handles, new Kokoro voices |
| The escalation echo | a typed line echoed back wrong | whichever line the player actually typed |
| The disappearance | the ally goes mid-sentence | which contact goes, and how |
| The reveal thread | the unfinished 2002 thread | the specific unfinished 2002 thread exposing the engine |

The **location permission trap** is framing, not a case slot — it runs unchanged at every start.

---

## Part 7 — Persistence & identity

Two modes, both disclosed. **Guest is the default and the pure experience; an account is an opt-in convenience, never required.**

### Guest mode (default)
Save lives entirely in IndexedDB. Once static files and model weights finish downloading, nothing leaves the tab. Portable via **export/import "case files"** (a JSON the player saves and re-loads — period-authentic: you back up your files on a floppy).

### Account mode (opt-in)
Creating an account persists the save to R2 so it resumes on any machine or browser.
- **Auth:** email **magic link / one-time code** (sent via **Resend**). No passwords.
- **Storage:** save blob → R2 under `saves/{accountId}/{caseId}.json`, read/written only by the owner, rate-limited.
- **The dumb-file-server rule relaxes *only* here.** Guest play still sends nothing.

### Fiction separation
In-game, the dead ARG **still has no servers** — the fiction never claims otherwise. Accounts are a **host-level** convenience offered by the real-world mirror (the app), not by the game.

### Disclosure
The README honest-limits states both modes plainly. The in-game "honest limits" notice names both modes.

### Security & privacy
- Save blobs are private and per-account.
- Email is PII: minimized, disclosed, never more than needed.
- The write path is rate-limited and requires a valid session.

### Build notes
- Guest mode is the **demo-default**: a judge never needs an account.
- Account mode sequences **after** the guest loop is fully playable.

---

## Part 8 — Open decisions / checks

- THE HUM, Overtone Interactive, Electronic Farts, `torch042`, `spectre`, `m0xie` are invented fiction names (Electronic Farts is a deliberate parody); no clash checks needed.
- Kokoro voice IDs above are candidates; confirm in the voice-casting pass / perf spike.
- Whether THE HUM becomes the in-game subtitle of **No One Here** (the ship name stays).
- Confirm the exact granted/denied/error line copy in the voice-casting and writing pass.
- Confirm the **Resend** magic-link flow (sender domain, rate limits, resend path).
- Account mode (Part 7): whether it ships in v1 or sequences as v2 behind the guest loop.

---

*Maps to `kiroween.md`: this is the "fiction bible" deliverable, the "steering" content for the cast engine, and the seed data for the case generator and solver-bot gate. Horror and solvability rules here are the acceptance criteria for every shipped case.*

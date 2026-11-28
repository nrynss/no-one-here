# Requirements — No One Here (THE HUM by Overtone Interactive)

## Overview

THE HUM was an alternate-reality game published in 2001 by **Electronic Farts** (a parody publisher). The studio was shut down in 2002, the servers went dark, and the case was never solved — because the community playing it vanished mid-investigation. The last forum posts end mid-sentence.

This is not a recreation. It is what remains.

A player finds the old client through a lost-media forum. They download it. The dial-up handshake completes. It answers. This is the experience: THE HUM's case resumes with one player — you — after a silence of more than twenty years. The community is gone; their AIM handles still log on at night.

The horror is ARG-native — *is this real?* — doubled by time: *is it still real?* Dread, not gore. The game noticed you. The game has been waiting.

**Publisher note:** Electronic Farts is a fiction. THE HUM and Overtone Interactive are invented. This project has no affiliation with EA, the *Majestic* trademark, or any real company. The game draws on the *Majestic* form — a diegetic client, characters who contact you, a "this is not a game" lineage — but the fiction, the case, and the publisher are entirely original.

---

## R1 — The client shell: a 2001 PC game interface

**R1.1** The application renders as a single-page diegetic PC game client from 2001. The aesthetic is beveled panels, fixed and tabbed panes, a low-colour palette, monospace and bitmap fonts: the *Majestic* / *Uplink* era. It is not a full OS desktop or window manager simulation — it is the game client itself.

**R1.2** The client has five fixed panels:
- **Comms / AIM-style chat pane** — contacts appear here; messages stream in token by token as a 2001 AIM conversation.
- **Email inbox and fax viewer** — in-fiction emails and faxes are delivered here; subject lines, headers, and attachments are period-accurate.
- **Dialer / relay console** — the player assembles and dials the 9-digit relay code; the console shows a modem connection sequence.
- **In-client archive browser with view-source** — a mini browser for in-fiction web pages and documents; view-source is a puzzle surface.
- **Installer / system check screen** — shown on first load; plays as a period installer scanning the player's system.

**R1.3** On first visit, before the case begins, the client shows an "offline / community gone" state: timestamps, last-seen notices, dead forum threads frozen at their last post in 2002.

**R1.4** The modem soundscape plays on client load: the dial-up handshake, then ambient line hiss throughout.

**Acceptance criteria:**
- Every panel is present and diegetically labelled.
- No panel displays a modern UI element (rounded corners excepted only where period-accurate; no flat icons, no Material, no Tailwind defaults).
- The modem handshake audio plays before the reading background appears.

---

## R2 — Progressive load: streamed interface and reading background

**R2.1** The client shell is visually complete and interactive within 3 seconds of first load. No model download blocks first paint.

**R2.2** While model weights download and initialise in background Web Workers, the client displays a **reading background** inside the client panels — the in-fiction dossier:
- The lost-media forum thread where the player found the download link.
- A 2001 press clipping about THE HUM ("the one that would change everything").
- Electronic Farts' 2002 shutdown notice.
- Archived community notes from 2001–2002, the last ones ending mid-sentence.

The reading background occupies the panels as though it were the case archive; it is not a loading screen. It is lore.

**R2.3** Model download progress is shown only as a diegetic status bar inside the client: *"restoring case files… [███░░░░░] 47%"*. No browser-native progress indicator is shown.

**R2.4** Beat 1 of the case — the installer check, the handshake, the reading background, the inbox cold open, and the first scripted contact — runs entirely on pre-authored content and requires no model inference. Live neural replies are not needed until Beat 2.

**R2.5** The model load is non-blocking throughout. If the player is mid-conversation when the model becomes ready, the transition from pre-authored to live cast is seamless and in-fiction.

**Acceptance criteria:**
- First paint ≤ 3 s on a 50 Mbps connection (measured with weights not cached).
- Beat 1 completes — the first scripted inbox message is delivered — before any model inference is attempted.
- The reading background contains all four dossier items listed in R2.2.

---

## R3 — The cast engine: stock LFM2.5-350M, in-browser, WebGPU-only

**R3.1** The cast engine runs **LiquidAI/LFM2.5-350M-ONNX** (LFM 1.0 licence) entirely in-browser, in a dedicated Web Worker, via `onnxruntime-web` on WebGPU. This is the one supported inference path; there is no WASM fallback and no capability-based rung selection.

**R3.2** The model is used stock — zero fine-tuning, zero RLHF, zero training pipeline. The shipped model is exactly the weights from the HuggingFace repository at the pinned revision, mirrored to R2.

**R3.3** Two quantization variants are served; the client selects at runtime:
- **q4f16** (255 MB) when the GPU reports `shader-f16` support.
- **q4** (294 MB) otherwise.

**R3.4** The generation loop is hand-written (not Transformers.js inference). The tokenizer uses Transformers.js. KV cache persists within a conversation. Liquid's recommended defaults are the starting point: temperature 0.1, top-k 50, repetition penalty 1.05; the eval gate (R8) confirms or adjusts sampling.

**R3.5** The cast engine is the **voice**, not the **mind**. It renders authorised lines in character. It never determines what is revealed, never reads the case graph, and cannot grant progress. All comprehension and unlock decisions live in the deterministic core (R4).

**R3.6** Character cards and conversation context are kept short by house rule (defined in the steering document) so prefill stays small and generation latency stays within the perf budget.

**R3.7** On devices without WebGPU, the cast engine does not load. Character lines fall back to pre-authored "cached transmission" fragments. The player is told (in period style) that the live cast is unavailable on their system.

**R3.8** The cast engine is swappable behind a harness interface. The same interface is implemented by the mock model used in CI.

**R3.9** The model licence (LFM 1.0) permits free use including commercial use below $10M annual revenue. The licence text is disclosed in the README and in the repo.

**Acceptance criteria:**
- The cast worker is a Web Worker; main-thread inference is prohibited.
- First token of a character line (≤ 60 output tokens) appears within 10 s of model-ready on the reference device (RTX 3060 class or Apple M2).
- No outbound network request is made once the model and assets are cached (verifiable via DevTools Network with cache warm).
- The mock model and the real cast engine implement the same TypeScript interface.

---

## R4 — The deterministic core: parser, case graph, unlock contracts

**R4.1** The deterministic core is plain TypeScript with no framework dependency. It owns: the case graph, the fact parser, unlock contracts, the contact scheduler, the contact-string filter, the offline city/region lookup, save state, and endings.

**R4.2** The **fact parser** reads facts from player input (typed text or transcribed speech). It never reads facts from cast-engine output. A hallucinated "clue" in a character's line cannot advance state.

**R4.3** Parser matching uses keyword and phrase contracts: exact match or normalised-exact (case-fold, whitespace-trim, punctuation-strip) at the base layer. The contracts are fully specified — no open-ended semantic matching. Every accepted phrase is listed.

**R4.4** The **d1 soft-parser rung** (Liquid d1-omni-600M or d1-2B, local, in-browser) is an optional second layer that judges whether a player's natural-language utterance shows a required fact. It operates behind the same eval gate as the cast engine. It never unlocks a gate by itself; the base parser handles all cases when d1 is unavailable or disabled.

**R4.5** **Unlock contracts**: a contact yields fragment F only when the conversation history shows facts A + B, as determined by the parser. The cast engine delivers the authorised fragment in character; it does not decide whether to deliver it.

**R4.6** The game state machine is serialisable to JSON. Every fragment, contact, and gate is either locked, in-progress, or unlocked, with a timestamp. The same seed always produces a byte-identical case.

**R4.7** The **contact-string filter** rewrites or blocks all phone numbers, email addresses, URLs, and social handles in cast-engine output: phone numbers become 555-format, email domains become `.invalid`, URLs point to in-fiction `.invalid` domains, and denylisted real names are replaced. This filter runs on every token before display.

**R4.8** The **offline city/region lookup** resolves a coarse rounded location coordinate (from the optional location permission, R6.1) against a bundled Natural Earth populated-places table. The lookup is local: no network call, no external API. The result is used in-fiction only and never stored.

**Acceptance criteria:**
- Given any fact a contract requires, the base parser accepts it on the first correct submission and rejects all others.
- A fact extracted from cast-engine output never causes a gate to advance.
- The same seed produces byte-identical case state across two fresh sessions.
- The contact-string filter: every phone number, email, URL, and denylisted name in a sample corpus of cast-engine output is rewritten or removed.

---

## R5 — The cast: hallucination as feature

**R5.1** The cast plays the vanished community — their AIM handles, their last posts, their unfinished theories — and THE HUM's in-fiction characters. It misremembers: wrong dates, invented handles, contradictions between contacts, confident nonsense. This is intentional.

**R5.2** The fiction motivates the unreliability: the contacts are the decayed memory of a dead community. The late-game reveal: the contacts were never scripted; the engine was *learning from the players* all along. (In-world: the 2002 community reverse-engineered it and found "barely a 40 KB state machine." The fiction holds regardless of the model's actual behaviour.)

**R5.3** Chat is rumour; fragments are evidence. Only fragments the core authorises carry an in-fiction "verified" mark (a logged file, a fax attachment, an archived page). The player and the solver bot read fragments, not chat.

**R5.4** Each character has a fixed voice (Kokoro voice assignment, R7) and a character card: short, narrow, written in the horror tone bible's register — terse 2001 AIM, no modern "AI assistant" voice.

**R5.5** Lines stream token by token into the comms pane, the way AIM messages typed themselves out. A "X is typing…" indicator appears before first token.

**R5.6** The cast **echoes the player**. After a threshold of player input accumulates, the core may authorise a beat in which a contact quotes something the player typed earlier, slightly wrong. The echo is a seeded mutation of the actual player text (one word swapped, one detail shifted). It is authored by the core from the player's own input — the cast engine renders it in character. This is the mechanical proof of "it was learning from you all along."

**R5.7** The horror tone rules in `kiroween-fiction-bible.md` Part 2 are hard rules for every cast line and every authored beat:
1. Dread, not gore.
2. Contact, not chase — things wait, things watch.
3. Absence is horror — one scare per beat; silence is scarier than noise.
4. The 2 a.m. rule — the fiction runs on its own late-night clock; latency is suspense.
5. Fictional victims only.
6. The game always knows; the README tells the truth.
7. The inversion — the reveal that the engine learns from its players.
8. Wrong leads mislead, never deadlock — a fallback always delivers within N turns.
9. The consent trap is the deepest scare.

**Acceptance criteria:**
- No character card exceeds the length limit defined in the steering document.
- The eval gate (R11) confirms: no line breaks character register; no line leaks an authorised fragment value before it is due; every line passes the contact-string filter.
- The echo beat fires in Case WAKEFIELD at the correct narrative moment and uses a mutation of actual player input, never an invented phrase.

---

## R6 — Consensual permission traps and always-available signals

**R6.1** The installer screen offers three opt-in permission requests, in period style:
- **Location** ("verify your local exchange") — at start. Reads the browser's Geolocation API once, rounds the coordinate to ~10 km, resolves it locally against the bundled city/region table (R4.8), and uses the result in-fiction only. Never stored; never sent.
- **Microphone** ("enable voice modem?") — before the first spoken-reply prompt. Feeds Moonshine (R9) for spoken replies. Never recorded; audio is dropped after transcription.
- **Camera** ("let me see the caller") — right before the payoff dial, in a diegetic prompt from the game. Reads a single frame, uses it in-fiction only (e.g. "I can see you"). Never stored; never sent.

**R6.2** Each permission denial routes to a **bluff**: the game claims to know anyway ("you think you're smart. But I already know where you live") — pure fiction. Denial changes nothing about play. The bluff is indistinguishable from a successful read.

**R6.3** **Always-available signals** (no permission required): local time, timezone, tab visibility, close/beforeunload attempts, battery level, connection type, device memory, CPU cores, screen resolution, and behavioural observations (typing speed, idle time). All are standard `navigator` / `window` values. All are used in-fiction only. None are sent anywhere.

**R6.4** Missing signals (browser doesn't expose them, or the value is null) are **invented**: a seeded per-session value is generated and used consistently throughout that session.

**R6.5** The README states exactly which signals the game reads, which are always-available vs. opt-in, and that all processing is local.

**Acceptance criteria:**
- Denying all three permission prompts does not alter the case path or any gate.
- Each denied permission triggers its bluff exactly once.
- No always-available signal value leaves the browser tab (verifiable via DevTools Network in guest mode).

---

## R7 — The voice: Kokoro-82M

**R7.1** Every call and voicemail is spoken by **Kokoro-82M** (Apache-2.0, `onnx-community/Kokoro-82M-v1.0-ONNX`) via `kokoro-js` 1.2.1. Both the library version and the model revision are pinned.

**R7.2** Kokoro runs in its own Web Worker. It starts on WASM so it does not compete with the cast engine for the GPU. Whether switching to WebGPU improves latency without starving the cast is measured in the perf spike and recorded.

**R7.3** `tts.stream()` takes a `TextSplitterStream` fed token by token from the cast engine and yields audio sentence by sentence. A call begins speaking before the character's line finishes generating.

**R7.4** Each character is assigned a fixed voice from Kokoro's 29 English voices (American and British). The whole vanished community is cast without voice reuse.

**R7.5** Kokoro's clean 24 kHz output is processed through a telephone-line filter in Web Audio: 300–3,400 Hz band-pass, light compression, line hiss, and occasional dropout.

**R7.6** Web Speech synthesis is kept as an emergency fallback if the Kokoro model fails to load, and only then.

**R7.7** Kokoro weights (86 MB q8f16, 92 MB q8) are served from R2 alongside the cast weights.

**Acceptance criteria:**
- A call begins producing audible audio before the full character line is generated.
- Each character's voice assignment is consistent across the whole session.
- The telephone filter is audible and period-accurate (no clean 24 kHz voice reaches the player unfiltered on a call).

---

## R8 — Spoken replies: Moonshine Tiny + Silero VAD

**R8.1** Players may answer calls aloud. Typed replies are the default. The microphone is opt-in (R6.1).

**R8.2** **Moonshine Tiny** (MIT, `onnx-community/moonshine-tiny-ONNX`) transcribes spoken replies via Transformers.js on WASM (CPU), so the GPU stays with the cast engine.

**R8.3** **Silero VAD** (MIT, `onnx-community/silero-vad`, 0.6 MB int8) detects speech boundaries. Recognition runs only on detected speech, never on silence.

**R8.4** Moonshine and Silero VAD download with the initial assets — before the player ever opts into the microphone. Turning the voice modem on later fetches nothing.

**R8.5** Transcribed text is passed to the fact parser (R4.2) exactly like typed text. A mishearing can never unlock a gate the player has not earned.

**R8.6** Invented handles and case-specific vocabulary are matched phonetically (Double Metaphone or equivalent) in the parser. Every case term matches its phonetic neighbours and no other case term (property-tested in CI).

**R8.7** The call log shows what the line "heard". When the parser cannot match, the contact says the line is bad and asks again. The mishearing is diegetic.

**R8.8** No audio recording leaves the browser tab. Audio is dropped after transcription.

**R8.9** Web Speech recognition is not used at any point — not as default, not as fallback. It sends audio to external servers.

**Acceptance criteria:**
- Moonshine and Silero weights are present in the initial asset manifest.
- Heard text that the parser matches unlocks the same gates as typed text with the same content.
- No audio data appears in DevTools Network.

---

## R9 — Case generation: seeded, finite, solvable

**R9.1** A single case is a **tight, single-sitting night of play**: approximately 10–15 minutes to complete on the intended path.

**R9.2** Cases are seeded: fragments, contacts, synthesis rules, and which medium hides which clue are assigned per-seed. The same seed always produces the same case. The player's seed is set at session start and recorded in save state.

**R9.3** The case's goal is assembly of a **9-digit relay code** and dialling it. The code is derived from fragments distributed across the five panels. The payoff: the dialer connects. Something calls back and reads the code back to the player — a confirmation, not an exit.

**R9.4** The case has a **surface structure** (reconstruct the relay code and dial it) and a **buried structure** (the relay code reaches the engine; the vanished community never left; the "case" was never external; the player's call makes them the next one the engine learns from). Every generated case preserves this buried meta-truth; only the investigative puzzle graph rerolls.

**R9.5** The generator guarantees solvability: every generated case must pass the solver bot (R10) before it is served. The generator does not serve an unsolvable case.

**R9.6** The case involves at least two characters voiced by the cast engine — one in-fiction game character and one vanished community member — and at least one fragment delivered by each medium (chat, email, fax, in-client web page).

**R9.7** The case includes a **disappearance beat**: an ally contact goes mid-sentence, their handle switches to offline in the users-online list, mirroring the 2002 cut-off. This beat is deterministic (scheduled by the core after a contract threshold), not random.

**R9.8** The case includes an **echo beat**: the core authorises a contact to quote something the player actually typed, slightly wrong (R5.6). This beat is scheduled after the player has shown at least two facts.

**R9.9** All in-fiction artefacts (documents, images, audio) are stored in R2 and served as static files. None are generated at runtime.

**R9.10** The case is completable by an unauthenticated player in a fresh session, with no account.

**R9.11** The case ends with a choice: **"close the case"** (the Escape ending — permanent log-off, case files deleted, screen dims to silence) or no action (the Unfinished ending — case stays open). Reopening after the Escape starts the Long Night state: the game resumes the same session already knowing the player.

**Reference case:** Case WAKEFIELD in `kiroween-fiction-bible.md` Part 5 is the fully-specified reference against which the generator and solver are developed. Its relay code is **086-971-314**, its fragments are F1 (fax, group **314** + ordering clue), F2 (voicemail, group **971**), and F3 (view-source, group **086**), and its synthesis rule is the reversal of the ledger's printed recovery list.

**Acceptance criteria:**
- The solver bot passes every case generated from the first 100 seeds.
- An unauthenticated player on the correct solution path reaches case-complete.
- Two runs with the same seed produce identical case graphs (byte-identical serialised JSON before any player action).
- The disappearance beat and the echo beat both fire in Case WAKEFIELD at their specified narrative positions.

---

## R10 — Solver bot: solvability proof in CI

**R10.1** The solver bot is an automated agent that walks the full solution path of a generated case against the mock model (R3.8). It runs in CI on every change to the core or the case generator.

**R10.2** The solver uses only the base parser (R4.3) — no model inference, no d1, no semantic matching. If the base parser cannot solve the case, the case is broken.

**R10.3** The solver asserts: every gate unlocks on correct submission; no gate is reachable before its contract's facts are shown; every state has a path to an ending (no soft-locks).

**R10.4** The solver output is a machine-readable JSON report: each gate, its solution, pass/fail, elapsed time, and the path taken.

**R10.5** CI fails if any gate fails or the report contains an error. `pnpm solve` exits 0 on a correct case and non-zero on any failure.

**Acceptance criteria:**
- `pnpm solve` exits 0 on the seeded case shipped with the game.
- The solver report lists every gate by id.
- CI runs the solver on every push that touches `core/` or the case generator.

---

## R11 — The eval gate: cast-engine protocol

**R11.1** A separate eval gate tests the real cast engine against a protocol checklist. It is not a CI gate (hosted CI runners have no WebGPU). It runs locally on the reference device before the model ships.

**R11.2** The eval gate tests: character lines stay in terse 2001 AIM register; no modern "AI assistant" tone breaks; every line is within the token budget; no authorised fragment value appears in a line before the core authorises it; every line passes the contact-string filter.

**R11.3** The eval gate also tests the perf budget: a character line (≤ 60 tokens) must be generated within the recorded budget on the reference device. The budget is recorded and committed to the repo.

**R11.4** The eval gate produces a JSON report. It is committed alongside the model manifest as evidence.

**Acceptance criteria:**
- The eval report is present in the repo before the model weights ship.
- No protocol failure (register break, fragment leak, filter miss) is acceptable.
- A perf regression beyond the recorded budget blocks the model from shipping.

---

## R12 — Hosting: Cloudflare Worker + R2

**R12.1** The application is hosted on **Cloudflare Workers Paid**. A Cloudflare Worker serves the SPA shell, the service worker, and the manifest from Workers assets; model weights and large binary assets (Kokoro, Moonshine, Silero, case artefacts) are served from R2 on the same origin.

**R12.2** Workers assets cap at 25 MB per file. Any asset exceeding 25 MB lives in R2 and is served via the Worker route. All asset routes are same-origin so the service worker's offline promise stays clean.

**R12.3** Model files are served with `Cache-Control: public, max-age=31536000, immutable`. The model manifest (JSON, with SHA-256 hashes for each file) is served without immutable so it can be updated.

**R12.4** The Worker handles 404s by returning `index.html` so client-side routing works.

**R12.5** The Worker is a **dumb file server by rule**: no game logic, no inference, no telemetry, no case state. The one exception is the opt-in account save-sync route (R13); that exception is documented and limited to sign-in and save-blob I/O.

**Acceptance criteria:**
- A fresh deploy is: upload changed assets to R2, publish the Worker. No config changes.
- The Worker code contains no inference, no game logic, and no case state outside the account save routes.
- Every asset over 25 MB is served from R2, not Workers assets.

---

## R13 — Optional account save sync

**R13.1** Save sync is opt-in. Guest play (the default) stores all state in `localStorage` and IndexedDB only. Guest play sends nothing to any server.

**R13.2** A player may create an account using a **magic-link email only** (sent via Resend). No password, no OAuth.

**R13.3** The sync payload is the serialised case-state JSON (R9.2). It is stored against the account in R2. No cast-engine output, no chat history, no audio, no transcripts are synced.

**R13.4** The Worker's `POST /save` and `GET /save` routes are **rate-limited** and scoped to the authenticated account. No save blob is accessible to any other account.

**R13.5** A player may export their save as a local file (download JSON) and import it on another device, entirely without an account. This is the guest cross-device path.

**R13.6** A player may delete their account and all associated server data at any time from within the game UI. The deletion is immediate and permanent.

**Acceptance criteria:**
- A new device with the same account reaches an identical case state after sync.
- Disabling sync leaves no data on the server; local state is unaffected.
- Guest mode: DevTools Network shows no POST to `/save` or any account endpoint.

---

## R14 — Honest limits: the README

**R14.1** The README states plainly:
- What the game reads (always-available signals, R6.3) and that all processing is local.
- What is opt-in (location, mic, camera, R6.1) and what each does.
- That the optional location is read once, rounded, resolved locally, and never stored or sent.
- That the game never contacts your real phone, email, or social accounts.
- That the only outbound email is the sign-in magic link, and only if you create an account.
- That guest play, once assets are downloaded, sends nothing.
- That the cast engine is a stock 350M language model running locally; its confabulations are intentional.
- The LFM 1.0 licence URL and the Apache-2.0 licence URL for Kokoro.

**R14.2** The launch-time hardware check (the installer screen, R1.2) includes a WebGPU check. If WebGPU is unavailable, the player is told in period style that their system does not meet requirements and the live cast will not run, with a note that the case is still completable with pre-authored fragments.

**R14.3** The installer screen lists system requirements in 2001 style, including: Windows 98/2000/XP or Mac OS 9.x / OS X 10.1+ (fictional); **actual requirement:** a WebGPU-capable browser (Chrome or Edge; Safari 26+ and Firefox 141+ listed once tested and confirmed).

**Acceptance criteria:**
- The README covers every item in R14.1.
- The hardware check runs before Beat 1 and correctly identifies the absence of WebGPU.

---

## Out of scope

- Multiplayer or shared-state mechanics (the community solving together is simulated, not real).
- Server-side inference of any kind.
- Fine-tuning, RLHF, or any modification to the shipped model weights.
- More than one seeded case at launch.
- A content-management interface for adding new cases.
- Real-time push (WebSockets, SSE) from the Worker.
- LFM2.5-1.2B, LFM3-1.7B, or LFM2.5-Audio-1.5B (not planned; reintroduced only if 350M fails the eval gate).
- A WASM inference fallback (dropped 17 Nov; WebGPU is the one supported path).
- Web Speech recognition at any point (sends audio to external servers; prohibited).
- A `llama.cpp` desktop client path (v2 consideration only, if WebGPU proves scarce on judge hardware).

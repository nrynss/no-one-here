# Tasks — No One Here (THE HUM by Overtone Interactive)

Tasks are ordered: each group unlocks after the previous group's foundation is testable. Within a group, tasks marked `[parallel]` can be worked concurrently.

## Size tags

| Tag | Meaning | Typical model tier |
|---|---|---|
| `[S]` | One file, one function, < 1 h | Fast/cheap (helper tier) |
| `[M]` | 2–4 files, some design judgement, 1–3 h | Standard |
| `[L]` | Cross-cutting, significant architecture, 3–8 h | Standard or strong |
| `[XL]` | Multi-session, senior reasoning required | Strong (primary tier) |
| `[W]` | Writing / fiction, no code | Prose-strong model |

---

## Group 1 — Repo scaffold and CI skeleton

- [ ] 1.1 `[S]` Initialise the repo: `pnpm init`, `tsconfig.json` (strict, `moduleResolution: bundler`), `.gitignore` (node_modules, dist, `*.onnx_data`, `*.onnx`, `eval-report.json`)
- [ ] 1.2 `[S]` Add Vite config: SPA, TypeScript, Web Worker support (`worker: { format: 'es' }`), `vite-plugin-pwa` for service worker generation
- [ ] 1.3 `[S]` Add Vitest config: `environment: 'jsdom'`, `coverage`, alias `$core` → `./core`, `$cast` → `./cast`
- [ ] 1.4 `[M]` Add ESLint + `eslint-plugin-thehum` stub: enforce no CSS framework imports and the approved font list in `.svelte` files; CI fails on violations
- [ ] 1.5 `[S]` Add `wrangler.toml`: Workers Paid plan, R2 binding `R2`, KV namespace binding `KV`, assets binding `ASSETS`, `not_found_handling = "single-page-application"`
- [ ] 1.6 `[M]` Add GitHub Actions CI workflow (`.github/workflows/ci.yml`): all `uses:` actions pinned to their full commit SHA (not a tag); steps: `pnpm install` → `pnpm audit --audit-level=high` → `tsc --noEmit` → `pnpm lint` → `pnpm test` → `pnpm solve`; use `actions/checkout@<SHA>`, `actions/setup-node@<SHA>`, `pnpm/action-setup@<SHA>` — look up current SHAs at time of writing
- [ ] 1.7 `[S]` Add `pnpm solve` script entry pointing to `scripts/solve.ts`; stub `solve.ts` that exits 0 (replaced in Group 3)

**Gate:** `pnpm tsc --noEmit`, `pnpm lint`, `pnpm test`, and `pnpm solve` all pass on the empty scaffold.

---

## Group 2 — `core/` types and save state

- [ ] 2.1 `[M]` `core/case/types.ts` — `Fragment`, `Gate`, `Contact`, `CaseGraph`, `Ending`, `FactKey`, `SaveState` as specified in the design; export all as named types
- [ ] 2.2 `[M]` `core/save/index.ts` — `serialise(state: SaveState): string` and `deserialise(json: string): SaveState`; Zod schema validates on deserialise; throws `SaveStateError` on invalid input
- [ ] 2.3 `[S]` Property test: `deserialise(serialise(state)) deepEquals state` for 1 000 generated `SaveState` values (fast-check)
- [ ] 2.4 `[M]` `core/save/storage.ts` — `loadGuest(): SaveState | null`, `saveGuest(state: SaveState): void` using `localStorage` key `thehum:save`; `exportJson(state: SaveState): void` triggers a file download; `importJson(file: File): Promise<SaveState>` reads and validates

**Gate:** property test passes; `pnpm test` green.

---

## Group 3 — Seeded generator and solver bot

- [ ] 3.1 `[S]` `core/case/prng.ts` — xorshift64 PRNG: `seed(n: number): PRNG`, `next(): number`, `nextInt(max: number): number`; no external dependency
- [ ] 3.2 `[L]` `core/case/generator.ts` — `generate(seed: number): CaseGraph`; uses PRNG to assign fragments to mediums, contacts to gates, and relay code digits to fragment values; calls `solve(graph)` before returning and throws `UnsolvableCaseError` if it fails
- [ ] 3.3 `[L]` `core/solver/index.ts` — BFS walk: `solve(graph: CaseGraph): SolverReport`; asserts each gate unlocks on its solution string; asserts no gate is reachable before its required facts; asserts every state has ≥ 1 outgoing transition; never calls inference
- [ ] 3.4 `[S]` `scripts/solve.ts` — runs `generate` + `solve` for seeds 0–99; writes `solver-report.json`; exits 0 if all pass, non-zero otherwise
- [ ] 3.5 `[S]` Property test: `generate(seed)` JSON equals `generate(seed)` JSON for 100 seeds (seed determinism)
- [ ] 3.6 `[S]` Property test: solver passes seeds 0–99 (completeness)
- [ ] 3.7 `[S]` Property test: every state in every graph from seeds 0–9 has ≥ 1 outgoing transition (no soft-locks)

**Gate:** `pnpm solve` exits 0; all property tests pass.

---

## Group 4 — Fact parser and contact-string filter `[parallel]`

- [ ] 4.1 `[S]` `core/parser/normalise.ts` — `normalise(input: string): string`: lowercase, trim, collapse whitespace, strip punctuation except hyphens in codes
- [ ] 4.2 `[M]` `core/parser/index.ts` — `extractFacts(input: string, contracts: Contract[]): FactKey[]`; base layer: normalised keyword and phrase scan; d1 rung stub (returns `[]`, replaced in Group 7)
- [ ] 4.3 `[M]` Unit tests: each contract's listed keywords and phrases are accepted; no unlisted input is accepted; normalisation handles edge cases (all-caps, trailing punctuation, mixed whitespace)
- [ ] 4.4 `[M]` `core/filter/index.ts` — `filterToken(token: string, denylist: string[]): string`; five rules in order: phone rewrite, email rewrite, URL rewrite, handle replace, denylist replace; each rule is a pure function with its own unit test
- [ ] 4.5 `[M]` Property test: 500 mock-model token sequences contain zero real phone numbers, emails, URLs, or denylisted names after filtering

**Gate:** unit tests and property tests pass; `pnpm test` green.

---

## Group 5 — Offline geo lookup and Double Metaphone

- [ ] 5.1 `[M]` `scripts/build-geo.ts` — reads Natural Earth populated places GeoJSON (committed to `scripts/data/`), writes `public/geo.bin`: packed binary rows of (lat f32, lng f32, city utf8-length-prefixed, country utf8-length-prefixed); run once at build time, output committed
- [ ] 5.2 `[M]` `core/geo/lookup.ts` — `lookupCity(lat: number, lng: number): { city: string; region: string; country: string }`; rounds to 0.1°; nearest-neighbour search over `geo.bin` loaded via `fetch('/geo.bin')` (cached after first load); never stores the result
- [ ] 5.3 `[S]` Unit test: `lookupCity(51.5, -0.1)` returns a London-area result; `lookupCity(40.7, -74.0)` returns a New York-area result
- [ ] 5.4 `[M]` `core/parser/phonetic.ts` — `buildPhoneticIndex(terms: string[]): PhoneticIndex`; `matchPhonetic(heard: string, index: PhoneticIndex): string[]`; uses `natural` package's Double Metaphone
- [ ] 5.5 `[S]` Property test: every case term in seeds 0–9 matches its own phonetic neighbours and no other case term's phonetic codes

**Gate:** unit tests pass; `geo.bin` is present and ≤ 3 MB.

---

## Group 6 — Cast harness and mock model

- [ ] 6.1 `[M]` `cast/harness.ts` — `CastEngine` interface: `ready(): Promise<void>`, `generate(opts: GenerateOpts): AsyncGenerator<string>`, `dispose(): void`; `GenerateOpts`, `Turn` types as in design
- [ ] 6.2 `[M]` `cast/mock.ts` — `MockCastEngine implements CastEngine`; constructor takes `script: string[][]` (array of token arrays per call); `generate()` yields tokens from the next script entry with configurable delay; `ready()` resolves immediately
- [ ] 6.3 `[S]` Unit tests: `MockCastEngine` yields the right tokens in order; `generate()` is an async generator; `dispose()` is a no-op
- [ ] 6.4 `[L]` `core/contracts/index.ts` — `GameCore` class: `constructor(graph: CaseGraph, state: SaveState)`; `submit(input: string): SubmitResult`; `authorise(fragment: Fragment): void`; `scheduleContact(): Contact | null`; all methods are synchronous; uses `extractFacts` and `filterToken` internally
- [ ] 6.5 `[M]` Unit tests for `GameCore`: correct input unlocks the right gate; wrong input does not advance state; authorised fragment is delivered on next `scheduleContact()`; a denied permission bluff fires exactly once

**Gate:** `pnpm test` green; `MockCastEngine` is the only inference used in all tests to this point.

---

## Group 7 — `cast.worker.ts`: LFM2.5-350M generation loop

- [ ] 7.1 `[S]` `public/manifest.json` — stub with correct shape; SHA-256 fields left as `"TBD"` until weights are mirrored to R2
- [ ] 7.2 `[L]` `cast/cast.worker.ts` — initialisation sequence: detect `shader-f16`, fetch model shard by manifest condition, verify SHA-256 via `crypto.subtle.digest`, load ONNX session via `onnxruntime-web/webgpu`, load tokenizer via Transformers.js, post `{ type: 'ready' }`
- [ ] 7.3 `[XL]` Hand-written generation loop in `cast.worker.ts`: `buildPrompt(opts)` → encode → step loop → `sample(logits, { temperature: 0.1, topK: 50, repetitionPenalty: 1.05 })` → decode → `filterToken` → yield token; EOS breaks the loop; KV cache threads through each step
- [ ] 7.4 `[M]` Worker message protocol in `cast.worker.ts`: handle `generate`, `classify`, `dispose` messages; post `token`, `done`, `error`, `classified` responses as specified in design
- [ ] 7.5 `[M]` `cast/cast-client.ts` — main-thread wrapper: wraps the Worker message protocol behind the `CastEngine` async-generator interface; `generate()` returns an `AsyncGenerator<string>` that yields tokens as they arrive
- [ ] 7.6 `[L]` d1 rung in `cast.worker.ts`: load d1-omni-600M ONNX session on first `classify` request; cache for session lifetime; `classifyFact()` returns `{ factKey, confidence }` or `null`; integrate into `extractFacts` stub from task 4.2 (replace the stub)
- [ ] 7.7 `[XL]` Eval gate `scripts/eval-gate.ts`: launch Playwright with Chrome (WebGPU); load the app; run 20 `generate` calls per contact using the mock case; assert register (no AI-assistant phrases), token budget (≤ 60 tokens, within perf budget), no fragment leaks, filter pass; write `eval-report.json`; `pnpm eval-gate` runs this

**Gate:** `pnpm eval-gate` passes and `eval-report.json` is committed; model weights are mirrored to R2 and `manifest.json` SHA-256 fields are filled.

---

## Group 8 — `tts.worker.ts`: Kokoro streaming voice

- [ ] 8.1 `[L]` `cast/tts.worker.ts` — initialise `kokoro-js` from R2 on WASM; post `{ type: 'ready' }`; handle `speak` messages; feed token stream into `TextSplitterStream` → `tts.stream()`; post `audioChunk` (Float32Array PCM, 24 kHz) per sentence; post `done`
- [ ] 8.2 `[M]` Voice registry in `cast/tts.worker.ts`: `Map<ContactId, string>` from contact ID to Kokoro voice name; built from the case graph at `speak` time; no two contacts share a voice
- [ ] 8.3 `[M]` `cast/tts-client.ts` — main-thread wrapper: `speak(voiceId: string, tokenStream: AsyncGenerator<string>): void`; passes tokens to the worker; routes `audioChunk` to `TelephoneFilter` before playing via Web Audio
- [ ] 8.4 `[M]` `shell/audio/TelephoneFilter.ts` — `BiquadFilterNode` (bandpass 300–3 400 Hz), `DynamicsCompressorNode`, looped noise source (gain 0.03); `process(pcm: Float32Array, sampleRate: 24000): AudioBuffer`
- [ ] 8.5 `[S]` Manual smoke test (documented in `scripts/eval-gate.ts`): a call begins producing audible audio before the full character line is generated; each character's voice is consistent; the telephone filter is audible

**Gate:** voice plays through the telephone filter in the eval gate run.

---

## Group 9 — `stt.worker.ts`: Moonshine + Silero VAD

- [x] 9.1 `[L]` `cast/stt.worker.ts` — initialise Silero VAD (0.6 MB int8) first, then Moonshine Tiny encoder + decoder via Transformers.js WASM; post `{ type: 'ready' }` after both load; both are present in the initial asset manifest and load at page start
- [x] 9.2 `[L]` AudioWorklet processor (`shell/audio/MicProcessor.worklet.ts`): resamples mic input to 16 kHz; writes frames to a `SharedArrayBuffer` ring buffer read by `stt.worker`
- [x] 9.3 `[L]` VAD loop in `stt.worker.ts`: reads ring buffer in 512-sample windows; runs Silero on each; accumulates frames during speech; on end-of-speech, passes clip to Moonshine; posts `{ type: 'transcript'; text: string }` to main thread; discards the clip
- [x] 9.4 `[M]` `cast/stt-client.ts` — main-thread wrapper: `enable(): Promise<void>` (calls `getUserMedia`, starts AudioWorklet); `disable(): void`; emits `transcript` events routed to `GameCore.submit()`
- [x] 9.5 `[M]` Integration test (Vitest + mock AudioWorklet): a scripted speech clip produces a transcript that the parser matches; a clip with no speech produces no transcript
- [x] 9.6 `[M]` Property test: Double Metaphone matching — heard text with one-phoneme errors on case vocabulary terms still matches; never matches a different term

**Gate:** spoken "dial" into a mic-enabled session submits to the parser identically to typing it; `pnpm test` green.

---

## Group 10 — `shell/`: installer, reading background, panels `[parallel]`

- [ ] 10.1 `[S]` `shell/theme.css` — CSS custom properties as specified in design: `--bg`, `--panel-bg`, `--panel-edge`, `--bevel-hi`, `--bevel-lo`, `--text`, `--text-dim`, `--accent`, `--verified`, `--alert`; web fonts `VT323` and `Fixedsys Excelsior` loaded locally from `public/fonts/`
- [ ] 10.2 `[L]` `shell/panels/InstallerPane.svelte` — six scan-line steps as in design; real WebGPU check on step 4; real location permission on step 5 (geo lookup on grant, bluff on deny); fires `{ type: 'installer-complete' }` event when done
- [ ] 10.3 `[L]` `shell/panels/CommsPane.svelte` — AIM-style panel: contact list (online/offline status), message thread per contact, token-by-token append via `appendToken(handle, token)`, "X is typing…" indicator, player input field
- [ ] 10.4 `[M]` `shell/panels/InboxPane.svelte` — email list with period-accurate headers (From, Date, Subject), message body viewer, fax viewer (renders in-fiction fax images with scan-line effect), attachment indicator
- [ ] 10.5 `[M]` `shell/panels/DialerPane.svelte` — digit display (9 slots, fills as fragments arrive), dial button (disabled until all 9 digits), modem connection sequence animation on dial, payoff state (line connected, something calls back)
- [ ] 10.6 `[M]` `shell/panels/ArchivePane.svelte` — URL bar (in-fiction `.invalid` domains), page renderer (renders in-fiction HTML from R2 artefacts), view-source toggle (shows raw HTML as a puzzle surface), navigation history (back/forward within in-fiction pages)
- [ ] 10.7 `[M]` `shell/reading/ReadingBackground.svelte` — four dossier documents as in-fiction panel content (forum thread in ArchivePane, press clipping + shutdown notice in InboxPane, frozen chat logs in CommsPane); fades out on all workers `ready`
- [ ] 10.8 `[M]` `shell/audio/ModemSoundscape.ts` — synthesised handshake sequence (oscillator events: carrier detect, negotiation chirps) then ambient hiss loop (filtered white noise, LFO volume); `play()` / `stop()`; no audio files needed
- [ ] 10.9 `[S]` `shell/StatusBar.svelte` — diegetic progress bar: "restoring case files… [███░░░░░] 47%"; updates as each worker weight file download completes; disappears when all workers post `ready`
- [ ] 10.10 `[M]` `shell/panels/SurveillancePanel.svelte` — 240 × 180 px floating overlay (top-right of client); renders the player's camera feed via `getUserMedia({video:true})` with desaturation CSS filter and scan-line overlay; fake "TRACKING" blinking amber indicator; appears only at Beat 7 camera grant; closes on the Escape ending; never shown if camera is denied
- [ ] 10.11 `[M]` Users-online strip in `CommsPane.svelte` — 20 px horizontal presence list at top of pane; filled `●` / empty `○` per contact; disappearance beat: ally dot switches `●` → `○` in one frame with last-seen timestamp; during reading background all community handles show offline with 2002 timestamps; hover tooltip shows last-active time

**Gate:** installer runs in a browser, all panels are visible and diegetically labelled, modem soundscape plays, `eslint-plugin-thehum` passes on all shell components.

---

## Group 11 — `App.svelte`: game-loop bridge

- [ ] 11.1 `[L]` `App.svelte` — root component: `GameCore` instance, `CastEngineClient`, `TtsClient`, `SttClient`; thin event loop as in design (`onPlayerInput` → `core.submit` → `cast.authorise` / `scheduleNextContact`); Svelte 5 runes for presentational state only
- [ ] 11.2 `[M]` `scheduleNextContact` in `App.svelte` — show typing indicator → start `cast.generate` → pipe token stream to `commsPane.appendToken` and `tts.speak` in parallel → on stream end, hide indicator
- [ ] 11.3 `[M]` Beat 1 script in `App.svelte` — pre-authored: installer complete → handshake audio → reading background → scripted cold-open inbox message delivered → first scripted contact message in CommsPane (`who is this?` → player types handle → `we've been waiting.`); no inference until Beat 2
- [ ] 11.4 `[M]` Beat 2 transition in `App.svelte` — triggered when all workers post `ready`; `ReadingBackground` fades out; `GameCore` advances to Beat 2; first live `cast.generate` call is made; transition is in-fiction (no visible mode switch)
- [ ] 11.5 `[M]` Permission bluff wiring in `App.svelte` — always-available signals (`navigator.connection`, `navigator.deviceMemory`, `navigator.hardwareConcurrency`, `screen`, `Date`, `document.visibilityState`, `window.onbeforeunload`, `navigator.getBattery()`, `navigator.language`, `matchMedia`, `maxTouchPoints`) read once at start, stored in session-scoped `$state`; missing values replaced by seeded per-session inventions; none posted anywhere
- [ ] 11.6 `[L]` Echo beat wiring in `App.svelte` — after the player has shown ≥2 facts, the core schedules the echo beat; `App.svelte` passes the actual player input text to `GameCore`; the core produces a seeded mutation (one word swapped) and authorises the contact to deliver it; the mutated text is part of the `GenerateOpts.authorisedFragment` payload, not generated by the cast engine
- [ ] 11.7 `[M]` Disappearance beat wiring in `App.svelte` — the core schedules the disappearance after a contract threshold; `App.svelte` receives the `ContactDisappeared` event and switches the ally's presence dot from online to offline in one frame; the contact's mid-sentence message is truncated at the scheduled character count
- [ ] 11.8 `[L]` Endings wiring in `App.svelte` — after the reveal beat: render "close the case" button; on click, delete `localStorage`/IndexedDB save (and POST `DELETE /save` for account players), dim screen to black over 2 s, hold final line, then silence; Long Night state: on reopen after Escape, detect the closed-case flag and resume the same session in a "known" state
- [ ] 11.9 `[M]` Save-state persistence in `App.svelte` — `saveGuest()` on every gate unlock and on `visibilitychange` (tab hide); load on mount; export/import wired to in-game UI controls
- [ ] 11.10 `[L]` Playwright end-to-end test: seed 0 (Case WAKEFIELD), correct solution path (reply torch042 → F1 fax → view-source F3 → voicemail F2 → reverse ledger order → dial 086-971-314 → camera prompt → reveal → Escape), case-complete state reached by unauthenticated player; no outbound network requests after asset cache warm

**Gate:** Playwright E2E test (11.10) passes; `pnpm solve` still exits 0.

---

## Group 12 — `worker/`: CF Worker file server and account routes

- [ ] 12.1 `[M]` `worker/index.ts` — file server as in design: R2 routing for `/models/` and `/artefacts/` with `immutable` cache headers; account route delegation; `ASSETS.fetch` for everything else; 404 → `index.html` via SPA binding
- [ ] 12.2 `[M]` `worker/account.ts` — `POST /auth/request`: validate email format, send magic link via Resend API (`RESEND_API_KEY` secret), link encodes a signed JWT (15-min expiry, `AUTH_SECRET` secret)
- [ ] 12.3 `[M]` `worker/account.ts` — `GET /auth/verify`: verify JWT, issue 30-day session token as `HttpOnly Secure SameSite=Strict` cookie; `DELETE /auth/session`: clear cookie
- [ ] 12.4 `[M]` `worker/account.ts` — `POST /save`: authenticated; write `SaveState` JSON (max 64 KB) to R2 at `saves/{accountId}`; KV rate-limit counter (`ratelimit:{accountId}:{hourSlot}`); return 429 on excess
- [ ] 12.5 `[S]` `worker/account.ts` — `GET /save`: authenticated; read from R2; 404 if none. `DELETE /save`: delete blob. `DELETE /auth`: delete blob + KV account record
- [ ] 12.6 `[L]` Worker unit tests (Vitest + `@cloudflare/vitest-pool-workers`): R2 routing returns `immutable` headers; unauthenticated `/save` returns 401; rate limit returns 429 after 10 POSTs in one hour slot; `DELETE /auth` removes both the KV record and the R2 blob
- [ ] 12.7 `[M]` `scripts/upload-r2.ts` — reads `manifest.json`, uploads each listed model file from a local `models/` directory to R2 using the Cloudflare API; skips files whose ETag matches; prints a summary

**Gate:** Worker unit tests pass; `wrangler deploy` succeeds to a preview URL; R2 model files are accessible from the preview URL with correct cache headers.

---

## Group 13 — Steering documents and Kiro hooks

- [ ] 13.1 `[W]` `.kiro/steering/character-cards.md` — house style: max 120 tokens per card; format (handle, year active, disposition, two speech examples, two things they'd never say); register rules (terse 2001 AIM, typos permitted, lowercase encouraged); no-AI-assistant-voice rule; source of truth: `kiroween-fiction-bible.md` Part 2
- [ ] 13.2 `[W]` `.kiro/steering/horror-tone.md` — the nine tone rules from `kiroween-fiction-bible.md` Part 2 verbatim, plus the cast-engine protocol implications of each: dread not gore; contact not chase; absence is horror; the 2 a.m. rule; fictional victims only; game always knows / README tells truth; the inversion; wrong leads mislead never deadlock; the consent trap
- [ ] 13.3 `[W]` `.kiro/steering/shell-style.md` — visual register: references (*Majestic*, *Uplink*, WinAMP 2.x, AIM 4.x); motion budget (case-file stamps only; surveillance panel cut, not fade); approved colour palette; approved font list
- [ ] 13.4 `[S]` `.kiro/hooks/solve-on-core-edit.md` — hook: on save of any file under `core/` or `scripts/solve.ts`, run `pnpm solve`; fail loudly if non-zero
- [ ] 13.5 `[S]` `.kiro/hooks/protocol-on-card-edit.md` — hook: on save of any character card or prompt template, run `pnpm test -- --grep protocol`
- [ ] 13.6 `[S]` `.kiro/hooks/no-network-on-shell-edit.md` — hook: on save of any file under `shell/`, run `pnpm test -- --grep no-network`
- [ ] 13.7 `[S]` `.kiro/hooks/hash-on-manifest-edit.md` — hook: on save of `public/manifest.json`, run `scripts/check-hashes.ts` (fetches each listed model from R2, verifies SHA-256)

**Gate:** all three steering files are present; hooks fire correctly on a test edit.

---

## Group 14 — Seeded case content (fiction)

*These tasks produce content, not code. They are the last dependency before a playable build. All content is specified in `kiroween-fiction-bible.md`.*

- [ ] 14.1 `[W]` Confirm `kiroween-fiction-bible.md` is the authoritative source; verify no spec contradicts it; note any gaps
- [ ] 14.2 `[W]` Write character cards for Case WAKEFIELD's four contacts (`torch042`, `spectre`, `m0xie`, *the voice*) conforming to the steering document format (max 120 tokens, handle / year active / disposition / two speech examples / two things they'd never say); commit to `core/case/seeds/wakefield/cards/`
- [ ] 14.3 `[S]` Assign Kokoro voice IDs for the four WAKEFIELD contacts (candidates: `torch042` → `bm_george`, `spectre` → `am_onyx`, `m0xie` → `af_nova`, *the voice* → `af_sky`); confirm in the perf spike and commit the voice registry to `core/case/seeds/wakefield/voices.json`
- [ ] 14.4 `[W]` Write the reading-background dossier for WAKEFIELD: lost-media forum thread HTML, 2001 press clipping, Electronic Farts shutdown notice letter, four community chat log excerpts ending mid-sentence; commit to `public/artefacts/wakefield/`
- [ ] 14.5 `[W]` Produce the WAKEFIELD in-fiction artefacts: Operations Ledger fax scan image (thermal-paper aesthetic, group **314**, the printed recovery list, the *"back to front"* marginal note); case-files archive page (2001-website styling, group **086** in an HTML comment); email bodies for torch042's cold-open and site-pointer messages
- [ ] 14.6 `[W]` Write and synthesise the voicemail audio script for F2 (*"nine… seven… one… she's still on the line"*) via Kokoro `af_sky` + telephone filter; commit to `public/artefacts/wakefield/voicemail-f2.mp3`; duration ≤ 20 s
- [ ] 14.7 `[M]` Write the echo-beat mutation rules for WAKEFIELD: seeded mutation swaps one word from the player's last substantive input (highest fact-match weight); unit-test that the mutation is always one word different, never identical, never nonsensical
- [ ] 14.8 `[W]` Write the reveal thread text: the last 2002 community thread exposing that the engine was learning from players; commit as `public/artefacts/wakefield/reveal-thread.html` (dead forum page, posts end mid-sentence)
- [ ] 14.9 `[W]` Write the three endings for WAKEFIELD: Escape authored text (`core/case/seeds/wakefield/endings/escape.txt`), Long Night opening message, Unfinished (no authored text; handled by game state)
- [ ] 14.10 `[S]` Run `pnpm solve` with seed 0 against the written WAKEFIELD content; fix any gate that fails; commit passing `solver-report.json`

**Gate:** `pnpm solve` passes seed 0 with the real case content; a manual playthrough reaches case-complete.

---

## Group 15 — README and deploy

- [ ] 15.1 `[W]` `README.md` — covers all items in R14.1: always-available signals, opt-in permissions, honest limits, no real contact, guest-mode network guarantee, cast engine disclosure, licence URLs; system requirements in 2001 style with actual WebGPU note
- [ ] 15.2 `[S]` Confirm LFM 1.0 licence text is committed to `LICENCES/LFM-1.0.txt`; Apache-2.0 for Kokoro committed to `LICENCES/Apache-2.0.txt`; `README.md` links both
- [ ] 15.3 `[S]` `scripts/upload-r2.ts` — full run against production R2 bucket; all model files present with correct SHA-256 in `manifest.json`
- [ ] 15.4 `[M]` `wrangler deploy` to production; smoke test: installer runs, modem plays, reading background appears, diegetic progress bar moves, Beat 1 scripted contact is delivered; every response sends COOP `same-origin` and COEP `require-corp`, and `.mjs`/`.wasm` assets have correct content types (design.md "Cross-origin isolation")
- [ ] 15.5 `[S]` Final `pnpm solve` run against production seed 0; `eval-report.json` committed; CI green on `main`

**Gate:** production URL is live; `pnpm solve` exits 0; CI is green; README covers all honest-limits items.

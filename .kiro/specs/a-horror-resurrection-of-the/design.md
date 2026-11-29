# Design — No One Here (THE HUM by Overtone Interactive)

## Guiding constraints

1. **Progress never depends on model quality.** The deterministic core gates every reveal. The cast engine voices it.
2. **Nothing leaves the tab in guest mode.** Once assets are cached, the game is a closed system.
3. **WebGPU is the one inference path.** No WASM fallback for the cast engine. No fallback ladder. One path, measured well.
4. **The Worker is a file server.** The one documented exception is opt-in account save sync.
5. **The cast hallucinates. That is load-bearing.** The design keeps hallucinations safe by separating chat (rumour) from fragments (evidence).

---

## Repository layout

```
no-one-here/
├── core/                   # Plain TypeScript, no framework
│   ├── case/               # Case graph types, generator, seed utilities
│   ├── parser/             # Fact parser: keyword contracts, normalisation, Double Metaphone
│   ├── contracts/          # Unlock contracts, contact scheduler, endings
│   ├── filter/             # Contact-string filter (phone, email, URL, denylist)
│   ├── geo/                # Offline city/region lookup (bundled Natural Earth table)
│   ├── save/               # Save-state serialisation / deserialisation
│   └── solver/             # Solver bot
├── cast/                   # Web Workers; no Svelte dependency
│   ├── cast.worker.ts      # LFM2.5-350M: onnxruntime-web + hand-written generation loop
│   ├── tts.worker.ts       # Kokoro-82M: kokoro-js, WASM default
│   ├── stt.worker.ts       # Moonshine Tiny + Silero VAD: Transformers.js WASM
│   └── harness.ts          # Shared CastEngine interface + mock implementation
├── shell/                  # Svelte 5 components
│   ├── panels/             # CommsPane, InboxPane, DialerPane, ArchivePane, InstallerPane
│   ├── reading/            # ReadingBackground: dossier documents
│   ├── audio/              # ModemSoundscape, TelephoneFilter (Web Audio)
│   └── App.svelte          # Root: panel layout, game-loop bridge
├── worker/                 # Cloudflare Worker
│   ├── index.ts            # File server + R2 routing + 404->index.html
│   └── account.ts          # /auth and /save routes (opt-in account only)
├── public/                 # Static assets served directly
│   ├── artefacts/          # In-fiction documents, images, audio (< 25 MB each)
│   └── manifest.json       # Asset manifest with SHA-256 hashes
├── scripts/
│   ├── solve.ts            # Entry point: pnpm solve
│   ├── eval-gate.ts        # Protocol eval gate (local, requires WebGPU)
│   └── upload-r2.ts        # R2 asset sync for deploy
├── vitest.config.ts
├── vite.config.ts
└── wrangler.toml
```

Model weights are **not in the repo**. `manifest.json` lists each file, its R2 path, its SHA-256, and its size.

---

## Module: `core/`

### Case graph

```ts
// core/case/types.ts
type FragmentId = string;
type ContactId = string;
type GateId = string;

interface Fragment {
  id: FragmentId;
  medium: 'chat' | 'email' | 'fax' | 'archive' | 'dialer';
  value: string;          // the actual clue content
  verified: boolean;      // true = carries the in-fiction "verified" mark
}

interface Gate {
  id: GateId;
  requiredFacts: FactKey[];   // AND: all must be shown
  unlocksFragment: FragmentId;
  hint1: string;              // free
  hint2: string;              // costs in-world wait
  solution: string;           // available via explicit "give up"
}

interface Contact {
  id: ContactId;
  handle: string;             // their AIM handle
  voiceId: string;            // Kokoro voice assignment
  characterCard: string;      // steering prompt; max 120 tokens
  gates: GateId[];            // gates this contact can unlock
}

interface CaseGraph {
  seed: number;
  contacts: Contact[];
  fragments: Fragment[];
  gates: Gate[];
  relayCode: string;          // the 9-digit payoff; derived from fragment values
  endings: Ending[];
}
```

### Seeded generator

`core/case/generator.ts` takes a `seed: number` and returns a `CaseGraph`. It uses a seeded PRNG (a small xorshift64 implementation, no dependency) to assign:
- which fragment goes to which medium
- which contact carries which gate
- which fragments compose the relay code digits

The generator calls `solver.solve(graph)` before returning. If the solver fails, it throws — the game never serves an unsolvable case.

Same seed → byte-identical `CaseGraph` is a property test: `fast-check` generates 100 seeds and asserts the JSON serialisation is identical across two calls.

### Fact parser

```ts
// core/parser/index.ts
interface FactKey { id: string; }

interface Contract {
  factKey: FactKey;
  // base layer: exact matches after normalise()
  keywords: string[];
  phrases: string[];
  // phonetic layer: Double Metaphone codes for case vocabulary
  phoneticCodes: string[];
}

function normalise(input: string): string;
// lowercase, trim, strip punctuation

function extractFacts(input: string, contracts: Contract[]): FactKey[];
// base layer first; d1 rung checked only when base layer finds nothing
```

The base layer is a simple scan: `normalise(input)` contains a keyword or phrase from the contract. No regex, no fuzzy distance. The list of accepted keywords and phrases for each contract is fully enumerated in the case seed.

The **d1 soft-parser rung** runs in `cast.worker.ts` (same worker as the cast engine, different model slot). It is called only when the base layer returns no facts. It returns a typed `{ factKey: FactKey; confidence: number }[]` and the core accepts any result with `confidence >= 0.8`. d1 never bypasses a base-layer rejection.

**Double Metaphone** (`natural` npm package, 83 kB, MIT) generates phonetic codes for every word in the case vocabulary at case-load time. Heard text (from Moonshine) is encoded and matched against these codes. This is the only additional matching step for speech input.

### Contact-string filter

`core/filter/index.ts` runs on every token the cast engine emits before it reaches the UI or the parser.

```ts
function filterToken(token: string, denylist: string[]): string;
```

Rules (applied in order):
1. Phone numbers matching `\b[\d\s\-\(\)]{7,}\b` → rewritten to `555-XXXX` format.
2. Email addresses → `handle@thehum.invalid`.
3. URLs → `http://archive.thehum.invalid/...` (domain replaced, path kept for in-fiction flavour).
4. Social handles matching `@[A-Za-z0-9_]{3,}` → replaced with a seeded in-fiction handle from the case's character list.
5. Denylist (real personal names, company names): exact match after normalise → replaced with `[REDACTED]`.

Property test: a corpus of 500 generated cast-engine outputs (using the mock model) contains zero phone numbers, real emails, real URLs, or denylisted names after filtering.

### Offline geo lookup

`core/geo/lookup.ts` bundles a 2.1 MB GeoJSON-derived table of Natural Earth populated places (public domain). At build time `scripts/build-geo.ts` converts the full dataset to a compact binary (city name, country, lat/lng centroid per row) and writes it to `public/geo.bin`.

```ts
function lookupCity(lat: number, lng: number): { city: string; region: string; country: string };
```

The lookup rounds the input coordinate to the nearest 0.1° before querying (≈ 10 km precision), then finds the nearest populated place by Euclidean distance on the rounded grid. The result is returned as a plain string and used exclusively to populate in-fiction text ("I know you're calling from [city]"). It is never stored in save state.

### Save state

```ts
interface SaveState {
  seed: number;
  sessionId: string;        // random UUID, generated once, never sent in guest mode
  gateState: Record<GateId, 'locked' | 'hinted' | 'unlocked'>;
  gateTimestamps: Record<GateId, number>;
  fragmentsFound: FragmentId[];
  relayDigits: string[];    // assembled so far
  beat: number;             // current narrative beat (1–N)
  ending: string | null;
}
```

Guest: stored in `localStorage` under `thehum:save`. Export writes the JSON directly; import reads and validates it with a Zod schema before applying.

Account: the same JSON, posted to `POST /save` after the player signs in.

### Solver bot

`core/solver/index.ts` implements a breadth-first walk of the case graph:

```ts
function solve(graph: CaseGraph): SolverReport;

interface SolverReport {
  seed: number;
  passed: boolean;
  gates: Array<{
    id: GateId;
    solution: string;
    passed: boolean;
    elapsedMs: number;
    pathToHere: GateId[];
  }>;
  error?: string;
}
```

The solver submits each gate's `solution` string to the base parser. It asserts the gate unlocks. It asserts no gate is reachable before its contract's required facts appear in the history. It asserts every state has at least one outgoing transition (no soft-locks). It never calls the cast engine or d1.

`pnpm solve` runs the solver against the first 100 seeds and exits 0 only if all pass.

---

## Module: `cast/`

### Harness interface

```ts
// cast/harness.ts
interface CastEngine {
  ready(): Promise<void>;
  generate(opts: GenerateOpts): AsyncGenerator<string>;  // token stream
  dispose(): void;
}

interface GenerateOpts {
  characterCard: string;
  conversationHistory: Turn[];
  authorisedFragment?: Fragment;   // set by core when a gate just unlocked
  maxTokens: number;               // ≤ 60
}

interface Turn {
  role: 'contact' | 'player';
  content: string;
}
```

`MockCastEngine` implements `CastEngine` and returns a scripted token stream. All CI tests use `MockCastEngine`.

### `cast.worker.ts` — LFM2.5-350M

**Initialisation sequence:**

1. Detect `shader-f16` support via `navigator.gpu.requestAdapter()` → `adapter.features.has('shader-f16')`.
2. Fetch the appropriate model shard from R2 (`q4f16` or `q4`), verifying SHA-256 against the manifest.
3. Load the ONNX session via `onnxruntime-web/webgpu`:
   ```ts
   const session = await ort.InferenceSession.create(modelBuffer, {
     executionProviders: ['webgpu'],
   });
   ```
4. Load the tokenizer from R2 via Transformers.js: `AutoTokenizer.from_pretrained(r2BaseUrl)`.
5. Post `{ type: 'ready' }` to the main thread.

**Generation loop:**

```ts
async function* generate(opts: GenerateOpts): AsyncGenerator<string> {
  const prompt = buildPrompt(opts);           // character card + history + fragment
  const inputIds = await tokenizer.encode(prompt);
  let kvCache = initialKvCache();
  const filter = createStreamFilter(denylist); // sees entities split across tokens

  for (let i = 0; i < opts.maxTokens; i++) {
    const { logits, newKvCache } = await runStep(session, inputIds, kvCache);
    kvCache = newKvCache;
    const tokenId = sample(logits, { temperature: 0.1, topK: 50, repetitionPenalty: 1.05 });
    if (tokenId === EOS_TOKEN_ID) break;
    const token = tokenizer.decode([tokenId]);
    const safe = filter.push(token);         // contact-string filter on every token
    if (safe) yield safe;
  }
  const tail = filter.flush();
  if (tail) yield tail;
}
```

Sampling parameters (`temperature`, `topK`, `repetitionPenalty`) are configurable at the worker level and confirmed by the eval gate before shipping.

**d1 rung** (same worker, separate ONNX session):

```ts
async function classifyFact(
  utterance: string,
  factKey: FactKey,
  contract: Contract
): Promise<{ factKey: FactKey; confidence: number } | null>
```

d1-omni-600M or d1-2B is loaded on demand when the base parser first needs it and cached for the session. It is a typed binary classifier: given the utterance and the contract description, it returns a confidence score. It never returns a fragment value.

**Worker message protocol:**

```ts
// main → worker
type CastRequest =
  | { type: 'generate'; id: string; opts: GenerateOpts }
  | { type: 'classify'; id: string; utterance: string; factKey: FactKey; contract: Contract }
  | { type: 'dispose' }

// worker → main
type CastResponse =
  | { type: 'ready' }
  | { type: 'token'; id: string; token: string }
  | { type: 'done'; id: string }
  | { type: 'classified'; id: string; result: { factKey: FactKey; confidence: number } | null }
  | { type: 'error'; id: string; message: string }
```

The main thread wraps this protocol behind the `CastEngine` async-generator interface.

### `tts.worker.ts` — Kokoro-82M

**Initialisation:** `kokoro-js` loads the Kokoro model from R2 on WASM. Posts `{ type: 'ready' }`.

**Streaming TTS:**

```ts
// main → worker
{ type: 'speak'; id: string; voiceId: string; tokenStream: ReadableStream<string> }
// worker → main  
{ type: 'audioChunk'; id: string; pcm: Float32Array; sampleRate: 24000 }
{ type: 'done'; id: string }
```

The worker feeds the token stream into `kokoro-js`'s `TextSplitterStream`, which calls `tts.stream()`. Each sentence that completes yields a `Float32Array` PCM chunk. The main thread passes each chunk through the telephone-line filter (Web Audio) before playing.

**Voice registry:** a `Map<ContactId, string>` from contact ID to Kokoro voice name. Built at case-load time from the contact list; each contact's `voiceId` is a stable index into Kokoro's 29 voices, assigned by the generator so no two contacts share a voice.

**As built (Group 8):** the token stream is not transferable in every browser, so the client sends `speak`, then `text` pieces, then `end` (or `cancel`); see `cast/tts-protocol.ts`. The registry is built from a `contacts` message (`buildVoiceRegistry` in `cast/voices.ts`) and refuses a shared or unshipped voice. Model and voice files load from `<base>models/kokoro/` (`?base=` on the worker URL, default `/`), each checked against `manifest.json`.

| Role | Contact (seed 0) | Kokoro voice | Why |
|---|---|---|---|
| ally | torch042 | `bm_george` | british male, calm and warm |
| watcher | spectre | `am_onyx` | american male, low and flat |
| gone | m0xie | `af_nova` | american female, thin and distant |
| voice | the voice | `af_sky` | american female, light, hard to place |

**ONNX Runtime for Kokoro:** kokoro-js 1.2.1 bundles transformers.js 3.8.1 and its own ONNX Runtime 1.22, whose default is to load `ort-wasm-simd-threaded.jsep.{mjs,wasm}` from cdn.jsdelivr.net. The worker sets kokoro-js `env.wasmPaths` to `<base>models/kokoro/ort/`. Both files are in `manifest.json` and are hash-checked before ORT loads them. They must match the bundled version; replace them when kokoro-js is upgraded. The cast worker's own ORT 1.31 wasm is bundled by Vite and served from our origin. The smoke run and the eval gate fail on any off-origin request.

**Perf record (R7.2), WASM, 2026-11-28:** headed Chromium on a 12-core Linux desktop, cross-origin isolated, tokens fed at 150 ms each. Model ready 3.5-5 s. Time from `speak()` to the first audio chunk: 4.2-10.8 s (first line of a session is slowest; it includes warm-up). Kokoro takes about 4-5 s per short sentence. Without isolation (one WASM thread) the first chunk took 9.6-30 s. WebGPU for Kokoro is not measured yet.

**Relay code in speech:** the contact-string filter rewrites any run of 7+ digits, so the full code 086-971-314 can never be spoken. Contacts never speak the whole code, only single three-digit groups that fragments already show, and Kokoro reads each group digit by digit ("nine, seven, one").

### `stt.worker.ts` — Moonshine Tiny + Silero VAD

**Initialisation:** Transformers.js on WASM loads `silero-vad` (0.6 MB) first (small, needed immediately when mic is enabled), then `moonshine-tiny-ONNX`. Both are present in the initial asset manifest; the worker initialises them at page load, not on mic enable.

**Mic pipeline:**

```
getUserMedia → AudioWorkletProcessor (ring buffer)
  → stt.worker (VAD: Silero)
      → speech detected → Moonshine transcription
          → { type: 'transcript'; text: string } → main thread
          → main thread → parser (same path as typed input)
```

The AudioWorklet passes 16 kHz PCM frames to the STT worker via a `SharedArrayBuffer` ring buffer. Silero VAD runs on each frame (512-sample window). When speech is detected, frames accumulate until end-of-speech, then the full clip goes to Moonshine. After transcription the clip is discarded — no buffer retention.

**As built (Group 9):** `stt.worker.ts` loads Silero VAD (`model_int8.onnx`, 0.6 MB) and then Moonshine Tiny (q8 encoder and merged decoder, 28 MB) through Transformers.js on WASM, and posts `ready` after both. The asset base comes from `?base=` as in the TTS worker. Files sit under `models/stt/` and are listed in `manifest.json`. The worker's `env.fetch` hash-checks each one and refuses any `models/stt/` file the manifest does not list. `env.allowRemoteModels` is off. ORT runs from `models/stt/ort/ort-wasm-simd-threaded.jsep.{mjs,wasm}` (the build Transformers.js 4.3.2 pairs with, onnxruntime-web 1.31.0-dev.20260914); replace both when `@huggingface/transformers` is upgraded.

`MicProcessor.worklet.ts` resamples to 16 kHz by area averaging and writes to a `SharedArrayBuffer` ring (`shell/audio/ring.ts`, 65536 samples, single writer and single reader). When the reader falls behind the newest samples are dropped. The worker polls the ring every 32 ms. Silero gets each 512-sample window with the 64 samples before it as context (v5 needs that). `Segmenter` starts speech at p >= 0.5, counts p < 0.35 as silence, ends after 600 ms of silence, keeps 160 ms before the first speech window, drops bursts under 160 ms and cuts a clip at 15 s. The finished clip goes to Moonshine and out of scope. Only `{ type: 'transcript', text }` leaves the worker. `disable()` posts `stop`, which drops a half-heard clip. `SttClient` (`cast/stt-client.ts`) calls `getUserMedia` on `enable()` only; the mic stream goes to the worklet and is not connected to the speakers. `routeToCore(core, ...)` sends each transcript to `GameCore.submitAsync`, the same entry as typed input.

**Perf record, WASM, 2026-11-29:** headed Chromium on a 12-core Linux desktop, cross-origin isolated. Both models ready in about 3.4 s (files from local disk). A Kokoro-voiced "dial" (5 s clip with 1.5 s of lead-in, played in a loop by Chrome as the fake mic) was transcribed "Dial." on every pass, first at 6.6 s after page start (about 3 s after the model was ready), then every 5 s. No off-origin request (`scripts/stt-smoke.ts` blocks and fails on any).

---

## Module: `shell/`

### Svelte 5 component structure

```
App.svelte
├── InstallerPane.svelte     (shown first; hidden after installer completes)
├── ReadingBackground.svelte (shown during weight download; integrated into panels)
└── ClientLayout.svelte
    ├── CommsPane.svelte      (AIM-style chat; token-by-token streaming)
    ├── InboxPane.svelte      (email + fax viewer; period-accurate headers)
    ├── DialerPane.svelte     (relay code assembly + modem connection sequence)
    ├── ArchivePane.svelte    (mini browser + view-source; in-fiction web pages)
    └── StatusBar.svelte     (diegetic progress: "restoring case files…")
```

### Game-loop bridge

`App.svelte` owns the bridge between the deterministic core and the shell. It is not a store-heavy reactive graph; it is a thin event loop:

```ts
// App.svelte <script>
const core = new GameCore(caseGraph, saveState);
const cast = new CastEngineClient(castWorker);
const tts  = new TtsClient(ttsWorker);

function onPlayerInput(text: string) {
  const result = core.submit(text);           // deterministic
  if (result.unlockedFragment) {
    cast.authorise(result.unlockedFragment);  // tells cast what it may now say
  }
  if (result.scheduleContact) {
    scheduleNextContact(result.scheduleContact);
  }
}

async function scheduleNextContact(contact: Contact) {
  // "X is typing..." indicator
  commsPane.showTyping(contact.handle);
  // stream tokens → commsPane + tts in parallel
  const stream = cast.generate({ contact, maxTokens: 60 });
  tts.speak(contact.voiceId, stream);
  for await (const token of stream) {
    commsPane.appendToken(contact.handle, token);
  }
}
```

Svelte 5 runes (`$state`, `$derived`) manage only presentational state: which panel is focused, whether the typing indicator is visible, the current progress bar value.

### Early-2000s visual design rules

These are enforced by a `shell/` lint rule (a custom ESLint plugin, `eslint-plugin-thehum`) that fails the build if any Svelte component imports a CSS framework or uses certain CSS properties:

- No `border-radius` values above 3px.
- No CSS custom properties from Tailwind or any design-system library.
- No `font-family` values outside the approved list: `'Courier New'`, `'Courier'`, `'VT323'` (Google Fonts, loaded locally), `'Fixedsys Excelsior'` (web font), `'Arial'`, `'Tahoma'`, `'Verdana'`.
- No SVG icons — only text characters, Unicode box-drawing characters, and inline PNGs for period-accurate iconography.

The colour palette (defined in `shell/theme.css`):

```css
:root {
  --bg:         #0a0a0a;
  --panel-bg:   #1a1a2e;
  --panel-edge: #2a2a4a;
  --bevel-hi:   #3a3a6a;
  --bevel-lo:   #0d0d1f;
  --text:       #c8c8e8;
  --text-dim:   #9090c8;    /* lightened for 4.5:1 on --panel-bg and --panel-edge */
  --accent:     #9b8cff;    /* MediumSlateBlue — period-accurate link colour */
  --verified:   #4a9a4a;    /* "verified" fragment mark */
  --alert:      #e86868;
  --signal:     #e86868;    /* recording dots (camera, mic) only; same value as --alert */
}
```

### Installer / hardware check

`InstallerPane.svelte` runs before anything else. Steps (each animated as a text scan line):

1. `Detecting operating system…` → reads `navigator.userAgent`, displays a fictional OS match ("Windows 2000 Professional detected").
2. `Checking DirectX version…` → always "DirectX 8.1 or later: OK" (fictional).
3. `Checking modem…` → reads `navigator.connection.effectiveType`, displays fictional baud rate.
4. `Checking WebGPU acceleration…` → actual `navigator.gpu` check. If absent: "WARNING: 3D acceleration unavailable. Live cast will run in archive mode." If present: "WebGPU: OK".
5. `Verifying location…` → fires the location permission request (R6.1). The scan line either resolves to the city name or to "Exchange lookup failed" (bluff, no functional difference).
6. `THE HUM — CLIENT v2.4.1 READY` → installer hides; reading background appears.

### Reading background

`ReadingBackground.svelte` renders the four dossier documents as in-fiction panel content:

- `ArchivePane` shows the lost-media forum thread (HTML, styled as a 2001 forum).
- `InboxPane` shows the press clipping (styled as a scanned article) and the Electronic Farts shutdown notice (styled as an official letter with the parody letterhead).
- `CommsPane` shows frozen community chat logs ending mid-sentence.
- `StatusBar` shows the diegetic progress bar: `"restoring case files… [███░░░░░] 47%"`.

As each weight file download completes, the progress bar updates. When all workers post `ready`, `ReadingBackground` fades out and the case's Beat 1 begins.

### Audio

`shell/audio/ModemSoundscape.ts` — a plain Web Audio module (not a Svelte component):

```ts
class ModemSoundscape {
  private ctx: AudioContext;
  play(): void;        // dial-up handshake sequence, then ambient hiss loop
  stop(): void;
}
```

The handshake is a sequence of scripted oscillator events (carrier detect tones, negotiation chirps). The ambient hiss is a filtered white noise node with a subtle LFO on volume. Both are synthesised; no audio files needed for the soundscape.

`shell/audio/TelephoneFilter.ts` — applied to Kokoro PCM output before playback:

```ts
class TelephoneFilter {
  private ctx: AudioContext;
  private bandpass: BiquadFilterNode;    // 300–3400 Hz
  private compressor: DynamicsCompressorNode;
  private hiss: AudioBufferSourceNode;   // looped noise, gain 0.03
  process(pcm: Float32Array, sampleRate: number): AudioBuffer;
}
```

---

## Module: `worker/`

### `index.ts` — file server

```ts
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Account routes (opt-in only)
    if (url.pathname.startsWith('/auth')) return handleAuth(request, env);
    if (url.pathname.startsWith('/save')) return handleSave(request, env);

    // R2 for large assets (model weights, audio artefacts)
    if (url.pathname.startsWith('/models/') || url.pathname.startsWith('/artefacts/')) {
      const obj = await env.R2.get(url.pathname.slice(1));
      if (!obj) return new Response('Not found', { status: 404 });
      return new Response(obj.body, {
        headers: {
          'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      });
    }

    // Workers assets for the SPA shell (< 25 MB files)
    // Cloudflare's static-asset binding handles this automatically;
    // 404 → index.html is configured via _redirects or the binding's not_found_handling.
    return env.ASSETS.fetch(request);
  }
};
```

### `account.ts` — sign-in and save sync

**Auth flow (magic-link via Resend):**

1. `POST /auth/request` — `{ email: string }` → Worker sends a magic link via Resend API. The link encodes a signed JWT (signed with `AUTH_SECRET`, 15-minute expiry) containing the email.
2. `GET /auth/verify?token=...` — Worker verifies the JWT, issues a session token (signed, 30-day expiry), sets it as an `HttpOnly Secure SameSite=Strict` cookie.
3. `DELETE /auth/session` — clears the cookie.

**Save routes:**

```
POST /save   — body: SaveState JSON (max 64 KB)
             — authenticated: writes to R2 at key `saves/{accountId}`
             — rate limit: 10 writes per hour per account (KV counter)

GET /save    — authenticated: reads from R2 at key `saves/{accountId}`
             — returns 404 if no save exists

DELETE /save — authenticated: deletes the save blob; 
DELETE /auth — deletes the save blob AND the account record
```

Account records (email → accountId mapping) are stored in a Workers KV namespace. The save blob is stored in R2. No Supabase, no D1; the entire account surface is two KV entries and one R2 object per user.

**Rate limiting:** a KV key `ratelimit:{accountId}:{hourSlot}` is incremented on each `POST /save`. Exceeding 10 writes per hour returns `429`.

---

## Asset manifest and weight delivery

`public/manifest.json` lists every model file:

```json
{
  "models": [
    {
      "id": "lfm2.5-350m-q4f16",
      "path": "models/lfm2.5-350m-q4f16.onnx_data",
      "sha256": "...",
      "sizeBytes": 267386880,
      "variant": "q4f16",
      "condition": "shader-f16"
    },
    {
      "id": "lfm2.5-350m-q4",
      "path": "models/lfm2.5-350m-q4.onnx_data",
      "sha256": "...",
      "sizeBytes": 308281344,
      "variant": "q4"
    },
    {
      "id": "kokoro-82m",
      "path": "models/kokoro-v1.0-q8f16.onnx",
      "sha256": "...",
      "sizeBytes": 90177536
    },
    {
      "id": "moonshine-tiny-encoder",
      "path": "models/moonshine-tiny-encoder.onnx",
      "sha256": "...",
      "sizeBytes": 23068672
    },
    {
      "id": "moonshine-tiny-decoder",
      "path": "models/moonshine-tiny-decoder-int8.onnx",
      "sha256": "...",
      "sizeBytes": 20971520
    },
    {
      "id": "silero-vad",
      "path": "models/silero_vad.onnx",
      "sha256": "...",
      "sizeBytes": 614400
    }
  ]
}
```

The cast worker fetches the LFM file, hashes it with `crypto.subtle.digest('SHA-256', buffer)`, and asserts it matches the manifest before loading the ONNX session. Same for Kokoro and Moonshine. If a hash mismatches, the worker posts an error and the shell displays a period-style "file corruption detected" message.

The service worker (`public/sw.js`, generated by Vite's `vite-plugin-pwa`) caches the SPA shell and the manifest on install. Model weights are **not** pre-cached by the service worker; they are cached by the browser's normal HTTP cache (`immutable` headers) after first fetch. This keeps the service worker install fast.

---

## CI pipeline

```yaml
# .github/workflows/ci.yml
jobs:
  check:
    steps:
      - pnpm install
      - pnpm tsc --noEmit
      - pnpm lint                  # ESLint including eslint-plugin-thehum
      - pnpm test                  # Vitest: core/, cast/harness.ts (mock), shell/ unit tests
      - pnpm solve                 # Solver bot: seeds 0–99
```

**Hooks (Kiro):**

| Event | Hook action |
|---|---|
| Edit `core/` or case generator | Re-run `pnpm solve` |
| Edit a character card or prompt template | Re-run `pnpm test -- --grep protocol` (contact-string filter + register tests against mock) |
| Edit `shell/` components | Re-run `pnpm test -- --grep no-network` |
| Update `manifest.json` | Re-run weight-hash check script |

The **eval gate** is not in CI. `scripts/eval-gate.ts` runs locally:

```
pnpm eval-gate
```

It loads the real cast engine (requires Chrome with WebGPU), generates 20 character lines per contact using the mock case, and asserts: register (no modern AI-assistant phrases), token budget (≤ 60 tokens per line, generated within perf budget), no fragment leaks (output does not contain any authorised fragment value), filter pass (contact-string filter passes on all output). Outputs `eval-report.json`.

---

## Property tests (fast-check, run in Vitest)

| Property | Assertion |
|---|---|
| **Seed determinism** | `generate(seed) JSON === generate(seed) JSON` for 100 seeds |
| **Solver completeness** | Solver passes seeds 0–99 |
| **No soft-locks** | Every state in every generated graph has ≥ 1 outgoing transition |
| **Parser correctness** | Every contract's listed keywords/phrases are accepted; no other input is |
| **Filter coverage** | 500 mock-model outputs contain 0 real phone numbers, emails, URLs, or denylisted names after filtering |
| **Phonetic uniqueness** | Every case term's Double Metaphone codes do not collide with any other case term |
| **No network (guest)** | Service worker intercept log contains 0 outbound requests after asset cache warm (Playwright test) |
| **Save round-trip** | `deserialise(serialise(state)) deepEquals state` for 1000 generated states |

---

## Steering documents (Kiro)

Three steering files live in `.kiro/steering/`:

**`character-cards.md`** — house style for character cards:
- Max 120 tokens per card.
- Format: handle, year active, disposition, two speech examples, two things they'd never say.
- No backstory prose; cards are prompts, not bios.
- Register: terse 2001 AIM. Short sentences. No punctuation flourishes. Lowercase encouraged. Typos permitted.

**`horror-tone.md`** — the tone bible:
- Dread, not gore. The horror is *noticing* and *being noticed*.
- The game waited. It does not attack.
- No jump scares in text. Dread builds through accumulation: the timestamps, the handles that were last seen years ago, the message that knows something it shouldn't.
- Signal red is for recording state only (mic live). Not for errors; not for the game's threats.

**`shell-style.md`** — the visual register:
- Reference: *Majestic* client, *Uplink*, WinAMP 2.x, AIM 4.x.
- Beveled edges, inset panels, monospace body text, pixel-art iconography.
- Motion budget: the case-file stamps (reading background → case start transition). Everywhere else: still.
- Colour: the approved palette only.
- Fonts: approved list only. `VT323` and `Fixedsys Excelsior` for labels; `Courier New` for body. (`Fixedsys Excelsior` is currently a stand-in: the DotGothic16 woff2 is served under that family name.)

---

## Cross-origin isolation

Every response from the site must carry `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. They let ONNX Runtime use several WASM threads, and Group 9's mic ring buffer needs `SharedArrayBuffer`. The Vite dev and preview servers send them (`vite.config.ts`). **Group 15 (deploy)** must send them from the Worker or `_headers`. Model files must be served with correct types (`.mjs` as `text/javascript`, `.wasm` as `application/wasm`). Under `require-corp` any cross-origin load without a CORP header is blocked, so all assets stay same-origin.

---

## Open decisions (resolved)

| Decision | Resolution |
|---|---|
| d1 soft-parser | Included in v1; loads on demand in `cast.worker.ts` |
| Kokoro on WebGPU vs WASM | WASM default; perf spike result committed to `eval-report.json` before ship |
| Save-sync backend | Workers KV (account records) + R2 (save blobs); no Supabase, no D1 |
| ONNX binding for LFM | `onnxruntime-web/webgpu` direct; Transformers.js for tokenizer only |
| Inference fallback | None; WebGPU only; no-WebGPU path uses pre-authored fragments |

---

## What is not designed here

The following are content, not architecture, and belong in separate specs:

- The seeded case content (fragment values, character cards, relay code construction rules).
- The in-fiction artefact files (documents, images, fax scans).
- The endings (what happens after the relay code is dialled).
- The fiction bible: THE HUM's in-world lore, Electronic Farts' parody history, the Overtone Interactive shutdown notice copy.

# No One Here

**Play [No One Here](https://noonehere.nryn.dev/) in your browser.**

[Watch the 2:42 demo on YouTube](https://www.youtube.com/watch?v=lT4K_3kJhJs) · [Kiroween 2026 submission](https://devpost.com/software/no-one-here)

A horror game that runs in your browser. You find an old chat archive from a community that vanished in 2001. Then someone starts writing back.

It is fiction. The game acts as if it knows where you are, what you do and who you are. Often it does not. This page says what the code really does. If the game and this page disagree, believe this page.

## How a session plays

1. You open the client and a contact writes first (torch042 in Wakefield, wren19 at the Night Desk). Say hi, or ask who it is.
2. When a contact sends you something, a button appears under their line (Open fax, Open archive). The same items are in the INBOX, FAX and ARCHIVE panels.
3. Read what you opened, then tell the contact what it says. The dialer fills three digits for each group, only when the game accepts what you told them. Getting something in your inbox does not fill it.
4. Stuck? Press [ NEED A HINT? ]. The first hint names where to look. The second narrows it. Neither gives the digits.
5. When every group is found (three in Wakefield, four at the Night Desk), the camera panel opens (if you allow it) and DIAL is ready. After the call you can close the case, or stay.

### The cases

| Case | How to start it | Groups |
|---|---|---|
| Wakefield (episode 1) | The default. | Three, nine digits. |
| Night Desk (episode 2, December 2001) | [Open Night Desk](https://noonehere.nryn.dev/?case=2), or use the NEXT CASE button on the landing page once Wakefield is done. | Four, twelve digits. |

Episode 2 is one fixed case: `?seed=` does nothing there. A Wakefield save that is still open is never overwritten. Close it first, or the landing page tells you it is open.

## Honest limits

### What the game reads without asking

These come from standard browser values. The code is in `shell/app/signals.ts`.

| Signal | Source |
|---|---|
| Local time, time zone, language | `Date`, `Intl`, `navigator.language` |
| Connection type | `navigator.connection` (Chrome and Edge only) |
| Device memory, CPU cores | `navigator.deviceMemory`, `navigator.hardwareConcurrency` |
| Screen size, touch points, dark mode | `screen`, `navigator.maxTouchPoints`, `matchMedia` |
| Battery level | `navigator.getBattery()` (Chrome and Edge only) |
| Tab visible or hidden | `document.visibilityState` |
| Tries to close the tab | `beforeunload` (counted, never blocked) |

- If the browser gives no value, the game makes one up from a random number kept in this browser (`thehum:signal-seed`), not from the case. It stays the same all session.
- The values live in memory for the session. They are not written to storage and are not sent anywhere.
- Only one thing reads two of these values back: the Night Desk's mail header (local time and time zone, see below). Nothing else in the game uses them.
- The installer screen also prints lines such as "DirectX 8.1 or later". The DirectX line is fixed text. The "operating system" line is a guess from your browser's user-agent text, shown as a 2001 name. The modem speed is a label picked from the connection type.
- Typing speed and idle time are **not** read.

### What you can choose to allow

| Permission | What it does | What it does not do |
|---|---|---|
| Location | The installer asks the browser once. The coordinate is rounded to 0.1 degree (about 11 km). It is matched in your tab against a bundled table of 7,342 towns (`public/geo.bin`, from Natural Earth). The town name appears on the installer screen. | Nothing is stored or sent. There is no map service or lookup website. |
| Microphone | Lets you answer calls aloud. Sound goes from the mic to a speech model in your tab. Only the text it hears comes back. | No recording is kept. Sound is not sent anywhere. |
| Camera | Shows your camera in a small "tracking" panel when the third group is found (the fourth at the Night Desk, where it is labelled DESK), just before you dial. The landing page names it too. | The picture goes to a video element only. The code never reads, saves or sends a frame. |

If you say no, play does not change. The game claims it knows anyway. That claim is made up. Saying no and saying yes lead to the same next scene.

The location request happens in the installer. The browser shows its own permission box, not a game dialog.

### The mail header in the Night Desk

The mail header in the desk case shows your computer's local time and time zone. They are read in your tab and never sent. The date is fixed. They are the same two values listed in the table above (`shell/app/signals.ts`). If the browser gives no time, the game makes one up from the random number kept in this browser. If it gives no time zone, the header shows `UTC`.

### The game "knows" things it does not

In the story, the game says it sees you, hears you and knows your town. Those lines are written in advance or made up by the cast model. The model never receives your address, coordinates, name, or any signal listed above. This is the horror rule "the game always knows; the README tells the truth".

### No real contact

The game never calls, texts or emails you. It never touches your phone, your email or your social accounts. Every contact in the story is a made-up character in a made-up case. The URLs and numbers shown in the game are invented (for example `archive.thehum.invalid`). A text filter blocks real brands, phone numbers and web addresses from cast output.

### The one email: sign-in

An optional account lets you keep a save across browsers. The Worker (`worker/account.ts`) can send one kind of email: a sign-in link, through Resend, only when an address is submitted to `/auth`. The Worker keeps a hash of the address, not the address. The saved game, at most 64 KB, is stored in R2 under an account id.

**The game screen has no sign-in form yet.** A default build never sends an email, because nothing calls `/auth`. Accounts can only be used when someone adds the form.

### Guest play

A guest has no account and sends no data. Everything the game fetches comes from its own site:

- the page and its code,
- `geo.bin`, `manifest.json`, fonts and story files,
- the model files (`/models/...`, hash-checked against `manifest.json` before use).

The libraries inside the speech and cast workers contain addresses on Hugging Face and a code CDN as defaults. The speech workers override them to point at the same site (`cast/stt.worker.ts`, `cast/tts-assets.ts`, `cast/tts.worker.ts`). The cast worker (`cast/cast.worker.ts`) now points its ONNX Runtime files at the same site too, but no check has run it under the guard, so that is what the code says, not something proven. `scripts/off-origin.ts` blocks and records any request that leaves the site. `scripts/tts-smoke.ts` and `scripts/stt-smoke.ts` use it on the voice and speech workers. **No automated check runs the whole game with that guard on.** To see for yourself, open the browser's Network tab and play as a guest.

Your save sits in your browser (`localStorage`, keys `thehum:save`, `thehum:closed` and `thehum:done`). "Close the case" deletes the save and keeps only the case seed (and the case name, for the Night Desk) under `thehum:closed`, so reopening is the same night. `thehum:done` is a list of the cases you have finished, such as `["wakefield"]`. It decides whether NEXT CASE shows. All three stay in your browser. If you have an account, it also deletes the cloud copy.

After the first load the files are held by your browser's normal cache. This build does not add its own offline cache for the model and speech files (`worker/pwa-workbox.ts` leaves them out). If the browser drops its cache, they download again.

### The cast engine

The characters' voices come from a stock language model, **LiquidAI LFM2.5-350M**, about 350 million parameters. It runs in a Web Worker in your tab on WebGPU, through ONNX Runtime Web. The model is used as published: no fine-tuning, no changes.

- It only writes the words. It cannot decide what is revealed, and it cannot give you progress. A plain program (`core/parser`, `core/contracts`) owns every clue.
- It is small. It makes things up, repeats itself and loses the thread. That is expected, and some of it is the point. Lines are capped at 60 tokens, so some end mid-sentence.
- A second model, **LiquidAI d1-omni-600M**, can be asked when your typed words do not match a plain rule. It answers one yes-or-no question: does this sentence mean a fact the game already named? It writes no text.
- Voices use **Kokoro-82M** (text to speech). Spoken replies use **Moonshine Tiny** and **Silero VAD** (speech to text). All run in your tab.

## System requirements

```
 MINIMUM                          RECOMMENDED
 Windows 98 / 2000 / XP           Windows XP
 Mac OS 9.x / OS X 10.1+          Mac OS X 10.1.3
 56K modem                        Broadband
 DirectX 8.1                      Sound card, speakers
```

That is the fiction. Those lines are only for the mood. The real needs are:

- **A browser with WebGPU.** Chrome or Edge, recent versions, on a desktop. The shader-f16 feature picks the smaller model file. Without it the game uses a larger one.
- Safari and Firefox are not tested. They are not listed as supported.
- About 0.9 GB for the first download (838 to 877 MB, depending on which cast model file your GPU can use). That is the cast model, the d1 model, voices and speech models.
- Enough memory for a 350M-parameter model. Use a desktop or laptop with a real GPU.

Without WebGPU the installer says so, and the game runs in "archive mode". The live characters do not load. You can finish the case with pre-written messages.

## Licences

| Part | Licence | Text |
|---|---|---|
| LFM2.5-350M and d1-omni-600M | LFM Open License v1.0. Free to use, including commercially, for organisations below US$10 million annual revenue. Larger organisations need a licence from Liquid AI. | [`LICENCES/LFM-1.0.txt`](LICENCES/LFM-1.0.txt), [online](https://huggingface.co/LiquidAI/LFM2.5-350M-ONNX/blob/main/LICENSE) |
| Kokoro-82M | Apache License 2.0 | [`LICENCES/Apache-2.0.txt`](LICENCES/Apache-2.0.txt), [online](https://www.apache.org/licenses/LICENSE-2.0) |

Moonshine Tiny and Silero VAD are used through the `onnx-community` mirrors on Hugging Face, which list the MIT licence. Place names come from Natural Earth (public domain).

This game's original code is licensed under [Apache License 2.0](LICENSE).

## Development

```sh
pnpm install
pnpm dev        # Vite dev server
pnpm tsc        # Type check
pnpm lint       # ESLint
pnpm test       # Vitest
pnpm solve      # Puzzle solvability check (Wakefield seeds 0 to 99, and the Night Desk)
pnpm build      # Production build
```

Stack: Svelte 5 and Vite, TypeScript, Cloudflare Workers and R2. Specs are in `.kiro/specs/a-horror-resurrection-of-the/`.

## CI gate

Every PR must pass: `pnpm tsc --noEmit`, `pnpm lint`, `pnpm test`, `pnpm solve`.

### eval-gate (local GPU)

`pnpm eval-gate [--lines N] [--first]` runs the real cast model in Chrome with WebGPU and checks every contact's lines (register, card words, token budget, fragment leaks, filter). `--first` samples each contact's first reply, before any player turn. It skips only contacts whose first reply is authored text, not model output: today that is the voice ("you called.", `AUTHORED_FIRST` in `shell/app/bridge.ts`). The skip is printed in the output. Nothing else is skipped.

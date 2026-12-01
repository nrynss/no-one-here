# Shell UX — No One Here

## Purpose

This document specifies the moment-to-moment interaction design of the shell: layout proportions, timing, panel behaviour, and the transitions between game beats. It is the authoritative reference for Group 10 (`shell/` components) and resolves everything the design left implicit.

It does not restate visual rules already in `design.md` (palette, fonts, motion budget) or `shell-style.md` (steering). It specifies what those rules look like in practice.

---

## 1 — Canvas and layout

### 1.1 The client window

The game renders into a fluid client "window" that fills the viewport inside a `--gutter` (0.5 rem) inset, up to a maximum width of 96 rem, centred with auto margins (no transform centring, so edges sit on whole pixels). It does not maximise. All sizes are rem; the root font size steps 16 / 20 / 24 / 32 px by viewport (1600x900, 2400x1300, 3600x2000), so the layout scales in whole steps.

```
Client window: viewport minus gutter, max 96 rem wide
Design minimum: 1 100 × 760 px (columns use minmax, so narrower viewports clip rather than reflow)
Root size: 16 px (default), 20 px (>=1600x900), 24 px (>=2400x1300), 32 px (>=3600x2000)
Pixel ratio: rendered at devicePixelRatio; CSS pixels follow the root step
```

The window has a **title bar** (1.5 rem): "THE HUM — CLIENT v2.4.1" left-aligned. The title-bar control buttons (minimise / maximise / close) and their bluff dialog are deferred and not built.

A **menu bar** (1.25 rem) sits below the title bar: FILE · CONNECT · ARCHIVE · HELP. ARCHIVE and HELP are buttons that take an `onclick` prop from the app; the dropdowns are deferred.

Below the menu bar is the **panel area** (all remaining height) and below that a **status strip** (`--row-h`, 1.75 rem; see §8).

### 1.2 Panel layout

The panel area is a three-column grid of `minmax(20rem,1fr) minmax(24rem,1.2fr) minmax(18rem,0.9fr)`. The draggable dividers are deferred; dividers are static.

```
┌──────────────────────────────────────────────────────────────────┐
│ Title bar (24 px)                                                │
├──────────────────────────────────────────────────────────────────┤
│ Menu bar (20 px)                                                 │
├───────────────────┬──────────────────────────┬───────────────────┤
│                   │                          │                   │
│  CommsPane        │  InboxPane               │  DialerPane       │
│  (default 320 px) │  (default 384 px)        │  (fixed 320 px)   │
│                   │                          │                   │
│                   ├──────────────────────────┤                   │
│                   │                          │                   │
│                   │  ArchivePane             │                   │
│                   │  (fills remaining height)│                   │
│                   │                          │                   │
├───────────────────┴──────────────────────────┴───────────────────┤
│ StatusBar (20 px)                                                │
└──────────────────────────────────────────────────────────────────┘
```

- **CommsPane** spans the full left-column height.
- **InboxPane** occupies the top half of the centre column.
- **ArchivePane** occupies the bottom half of the centre column.
- **DialerPane** spans the full right-column height. The bottom `--cam-h` (11.25 rem) of that column is reserved for the camera feed; the "close the case" button sits static beneath it.
- Draggable dividers and saved divider positions are deferred.

**InstallerPane** is an overlay covering the panel area, above the panel layout in z-order, with the setup text in a centred bevelled window (VT323 1.5 rem; 1.25 rem below 1280 px wide). It is removed from the DOM once the installer completes — not hidden.

### 1.3 Panel chrome

Each panel has:
- A **panel header** (1.5 rem): beveled title bar with the panel name in `VT323` 1.25 rem and an icon (Unicode character). The cosmetic close/collapse control is deferred.
- A **panel body**: scrollable content area; `overflow-y: auto`, custom scrollbar (`::-webkit-scrollbar`, 0.75 rem = 12 px at the 16 px root, `--panel-edge` thumb with a bevel, no arrows). 3 px was too narrow to grab. Browsers without the pseudo-elements get `scrollbar-color` inside `@supports not selector(::-webkit-scrollbar)`, because the standard properties switch the pseudo-elements off in Chromium.
- An **inset border**: `--bevel-w` (1 px; 2 px at the 32 px root) `--bevel-lo` on top-left, `--bevel-hi` on bottom-right, plus a second line in `--panel-edge` drawn with `outline` just inside the border. No `box-shadow` (amendment: the inner line is an outline, so the rule stands).

---

## 2 — Installer sequence

### 2.1 Timing and scan-line rendering

Each installer step is a line of monospace text that types itself out at **40 characters per second** — not word by word, character by character, the way a terminal prints output. After the final character, there is a 200 ms pause, then the result suffix appears instantly.

```
Detecting operating system.............. Windows 2000 Professional  ✓
Checking DirectX version................ DirectX 8.1 or later       ✓
Checking modem.......................... 56K V.90 detected          ✓
Checking WebGPU acceleration............ [result — see below]
Verifying local exchange................ [result — see below]
─────────────────────────────────────────────────────────────────────
  THE HUM — CLIENT v2.4.1 READY
  Press any key to continue
```

The dots between label and result are a fixed-width pad: each line is 56 characters to the result column. Dots fill the gap.

The cursor is a blinking block `█` (600 ms on / 400 ms off) that sits at the current print position and disappears when the line is complete.

There is no skip. The player cannot press a key to advance. The sequence runs at its own pace. This is a 2001 installer.

### 2.2 Step-by-step behaviour

**Step 1 — OS detect:** reads `navigator.userAgent`. Always resolves to a period-accurate fiction:
- Chrome/Edge on Windows → "Windows 2000 Professional"
- Chrome/Edge on Mac → "Mac OS X 10.1.3"
- Anything else → "Windows 98 Second Edition"

**Step 2 — DirectX:** always "DirectX 8.1 or later ✓". No real check.

**Step 3 — Modem:** reads `navigator.connection?.effectiveType`. Maps:
- `4g` → "56K V.90 detected"
- `3g` → "33.6K V.34 detected"
- `2g` or `slow-2g` → "14.4K V.32bis detected"
- absent → "56K V.90 detected" (invented)

**Step 4 — WebGPU:** real check. Two outcomes:
- Present: "WebGPU: OK ✓"
- Absent: "3D acceleration unavailable — archive mode ⚠" in `--alert` colour. Play a brief error tone (200 ms, low-pitched oscillator). The installer continues; the case is still playable.

**Step 5 — Location:** fires `navigator.geolocation.getCurrentPosition()`. Three outcomes:
- Granted: runs geo lookup (R4.8); prints the city name: "Exchange verified — [City], [Country] ✓"
- Denied / error: "Exchange lookup failed — routing blind ✓" in `--text-dim`. The ✓ is intentional — it "succeeded" at routing blind. No error tone.
- Timeout (> 4 s): treated as denied.

**Separator and READY line:** after a 400 ms pause, the separator rule prints instantly. Then "THE HUM — CLIENT v2.4.1 READY" in `--accent` colour, full-width centred. Then "Press any key to continue" blinking at 800 ms. Any keypress or click dismisses the installer.

### 2.3 Background during installer

While the installer runs, model weights are already downloading in background workers (started before the installer screen renders). The installer does not show weight progress — the StatusBar beneath the panel area does, but it is obscured by the InstallerPane overlay. This is intentional: the player watches the installer, the downloads happen silently.

---

## 3 — Reading background

### 3.1 When it appears

The InstallerPane dismisses (player presses a key). The panel layout is now visible. The four dossier documents are already loaded into the panels as static content. The modem handshake audio begins immediately (< 100 ms after dismissal). The StatusBar shows the diegetic progress bar.

There is no fade-in for the panels — they are simply present, as if the client just connected. The only animation here is the modem handshake audio.

### 3.2 Document placement

| Panel | Document |
|---|---|
| CommsPane | Frozen community chat logs — the last session, ending mid-sentence in 2002. Scrolled to the bottom (most recent message visible). No input field visible yet. |
| InboxPane (top tab: INBOX) | Two items: "Electronic Farts — Studio Closure Notice" (2002-03-14) and "THE HUM — PRESS KIT" (2001-09-07). Both are pre-opened: the closure notice is the active message. |
| ArchivePane | The lost-media forum thread. Rendered as a 2001 forum page (HTML in the in-client browser). Scrolled to show the post with the client download link near the bottom. |
| DialerPane | Blank. Nine empty digit slots. The DIAL button is greyed out and labelled "AWAITING SIGNAL". A small text block below: "RELAY CONSOLE OFFLINE — case files restoring…" |

### 3.3 The closure notice (InboxPane)

Rendered as a period-accurate HTML email:

```
FROM:    pr@electronicfarts.com
TO:      thehum-community@lists.overtoneinteractive.com
DATE:    14 March 2002  09:41 EST
SUBJECT: Studio Closure — Overtone Interactive

                    [ELECTRONIC FARTS LETTERHEAD — parody logo]

Dear THE HUM Community,

It is with regret that Electronic Farts announces the immediate closure
of Overtone Interactive, effective today, 14 March 2002.

THE HUM will not be completed. The case will not be resolved. The servers
will go dark at midnight EST on 15 March 2002.

We know this is not what any of us wanted.

Thank you for playing.

  — Electronic Farts Publishing
    New York / Los Angeles
```

The letterhead is a simple ASCII-art block with "ELECTRONIC FARTS" in a blocky font. It is a parody; it reads as one.

### 3.4 StatusBar during reading background

```
[ restoring case files…  ████████░░░░░░░░░░░░  43%  |  LFM2.5-350M ]
```

The bar fills continuously as download bytes arrive. The percentage is real (bytes received / total bytes from manifest). The model name shown is the one currently downloading. When all workers post `ready`, the bar reads:

```
[ case files restored  ████████████████████  100%  |  SYSTEM READY ]
```

It holds this state for 1 200 ms, then fades to the normal status strip content (connection indicator, session time).

### 3.5 Transition to Beat 1

After `SYSTEM READY` holds for 1 200 ms:

1. The frozen chat logs in CommsPane **scroll up** by one screen-height over 800 ms (CSS `scroll-behavior: smooth` equivalent, driven by a JS interval — not CSS transition — so it feels like the terminal is filling). This is the **case-file stamp**: the one permitted animation.
2. At the end of the scroll, the logs clear entirely (removed from DOM in one frame — no fade).
3. A new message appears at the top of the now-empty CommsPane thread: the Beat 1 scripted cold-open contact message, typed out token by token (see §5.1).
4. Simultaneously, the input field slides up from the bottom of CommsPane over 300 ms (height 0 → 32 px). This is part of the stamp motion budget.
5. The InboxPane switches tabs: a new unread message indicator appears on the INBOX tab (a small `[1]` badge in `--accent`), and the closure notice is replaced by the first scripted in-fiction email (Beat 1 delivery).

Nothing else moves. The ArchivePane and DialerPane are unchanged.

---

## 4 — CommsPane: the AIM conversation

### 4.1 Message layout

Each message in the thread is a block:

```
┌─────────────────────────────────────────────────────┐
│ g0stSignal (9:14 PM)                                │
│ you need to check the exchange logs. all of them.   │
└─────────────────────────────────────────────────────┘
```

- Handle and timestamp on one line, in `--text-dim` `Courier New` 11 px.
- Message body below, in `--text` `Courier New` 12 px.
- No avatar, no bubble border. The block has 4 px top padding and no other decoration.
- Player messages are right-aligned, same format, handle reads "YOU".
- A thin 1 px `--panel-edge` rule separates consecutive messages from different senders. Same-sender consecutive messages have no rule.

### 4.2 Token-by-token streaming

A contact's message appears character by character. The rate is **not** uniform: it varies slightly (±20%) around a mean of **80 characters per second**, seeded per message so it feels irregular rather than mechanical. This matches the rhythm of someone typing.

The "X is typing…" indicator appears in the message area as a pending block:

```
g0stSignal is typing  ▌
```

The `▌` blinks at 500 ms. It appears as soon as the contact is scheduled (before the first token) and is replaced by the message block when the first token arrives.

A contact's message is never shown until the first token arrives. If inference takes longer than 10 s (from "typing…" to first token), the contact falls back to a pre-authored line delivered instantly: "hold on. the line's breaking up." followed by the scripted fragment delivery. This is the in-fiction fallback for slow inference.

### 4.3 Player input field

32 px tall, full column width, `Courier New` 12 px. Placeholder text: `type a message…` in `--text-dim`. Border: 1 px `--bevel-lo` top/left, 1 px `--bevel-hi` bottom/right (inset style).

Enter submits. Shift+Enter inserts a newline (the input expands to max 80 px). The field is disabled (greyed, not focusable) while a contact is typing. It re-enables when the typing indicator disappears.

If the microphone is enabled (voice modem on), a small mic indicator sits to the right of the input field: a red circle `●` when listening (Silero VAD detected speech), a grey circle `○` when idle. No text; no label. The red circle is the only use of `--alert` for the mic — this matches the "signal red for recording state only" rule.

### 4.4 Fragment delivery in chat

When the core authorises a fragment whose medium is `chat`, the contact delivers it in-character. After the contact's line streams in, a **verified attachment block** appears below the message, visually distinct:

```
┌─────────────────────────────────────────────────────┐
│ [VERIFIED LOG ATTACHED]                             │
│ fragment-id: exchange-log-07.txt                    │
│ ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░  received            │
└─────────────────────────────────────────────────────┘
```

The progress bar in the attachment block fills over 1 200 ms (pure CSS animation). The block uses `--verified` for the label colour. After it fills, the fragment value is appended below it in `--verified` monospace — the actual clue text. This is the only moment `--verified` appears.

---

## 5 — InboxPane: email and fax viewer

### 5.1 Layout

Two tabs across the panel header: **INBOX** and **FAX**. Active tab is beveled-out (lighter background); inactive is beveled-in. Tab switch is instant, no animation.

**INBOX tab:** a list of message rows (20 px each):

```
  ● g0stSignal@thehum.invalid       re: exchange logs          9:17 PM
    pr@electronicfarts.com          Studio Closure Notice      2002-03-14
```

Unread messages have a filled dot `●` in `--accent`. Read messages have no dot. Clicking a row opens the message body below the list (the list occupies the top 160 px; the body fills the rest).

Message body is rendered as plain text with period-accurate email headers visible:

```
FROM:    g0stSignal@thehum.invalid
TO:      you
DATE:    [current session date/time]
SUBJECT: re: exchange logs

[body text in Courier New 12px]
```

Attachments render as a named block with a `[VIEW]` button that opens the artefact in ArchivePane.

**FAX tab:** a list of received faxes (title, sender, date). Clicking one opens the fax viewer: the fax image rendered full-width with a subtle scan-line CSS overlay (repeating linear gradient, 2 px black stripes at 15% opacity) to simulate thermal paper. No zoom; no controls.

### 5.2 New message delivery

When the core delivers a new email or fax, the INBOX or FAX tab gains an unread badge `[N]` in `--accent`. No sound. No animation. The badge is the only signal. The player may read it whenever they want; it does not interrupt play.

---

## 6 — ArchivePane: in-client browser

### 6.1 Chrome

```
┌─[ ◄ ]─[ ► ]──────────────────────────────────────────────[ SRC ]─┐
│  http://archive.thehum.invalid/logs/exchange-07.html              │
└───────────────────────────────────────────────────────────────────┘
```

- Back `◄` and forward `►` buttons: enabled/disabled state shown by colour (`--text` / `--text-dim`). Navigate within in-fiction pages only.
- URL bar: read-only display (not a text input). Shows the current in-fiction URL. `Courier New` 11 px.
- `[SRC]` button: toggles view-source mode. In source mode the button label changes to `[RENDERED]`.

### 6.2 Page rendering

In-fiction pages are HTML files served from R2 (`/artefacts/*.html`). They are rendered inside the ArchivePane body in an `<iframe>` with `sandbox="allow-same-origin"` (no scripts, no forms, no popups). The iframe has no border. The page's own CSS is preserved — in-fiction pages are styled as 2001 websites (table layouts, inline styles, Web 1.0 aesthetic).

The iframe content inherits the client window's scroll-lock. Mouse-wheel scroll inside the iframe scrolls the iframe content, not the outer panel.

### 6.3 View-source mode

Toggles between the rendered page and its raw HTML source. Source mode renders in `Courier New` 11 px, `--bg` background, `--text` colour. Syntax highlighting is minimal: HTML tags in `--accent`, attribute values in `--verified`, comments in `--text-dim`. This is the puzzle surface — hidden HTML comments and data attributes are where archive-medium clues live.

No animation on the toggle. It is instant.

### 6.4 Fragment delivery in archive

When the core authorises a fragment whose medium is `archive`, ArchivePane navigates automatically to the relevant in-fiction page. The URL bar updates. The page renders. A period-accurate "NEW FILE RECEIVED" banner (1 px `--verified` border, `--verified` label text, 20 px tall) appears above the iframe for 3 s then disappears.

---

## 7 — DialerPane: relay console

### 7.1 Digit slots

Nine digit slots across the panel, each 28 × 36 px, separated by 4 px gaps. Two groups of three separated by an 8 px gap (XXX XXX XXX). Each slot has an inset bevel border. Empty slots show `_` in `--text-dim`. Filled slots show the digit in `--text` `VT323` 24 px.

Digits fill as fragments arrive — not from left to right, but in the order the case assigns them. A digit slot fills with a brief flash (100 ms `--accent` background → normal) when it receives its value. This is a micro-motion, not part of the main motion budget; it is a state-change indicator.

Each group of three carries a position label only (`1 OF 3`, `2 OF 3`, `3 OF 3`, left to right). Labels never name evidence: the clues arrive in reverse order on purpose. When the game accepts a finding, one line under the slots names the evidence that earned it (`Fax group confirmed`, `Voicemail group confirmed`, `Archive group confirmed`). It shows once per finding, in `--verified`, with no animation. A group restored from a save shows no line.

### 7.2 DIAL button

Below the digit slots. 200 × 32 px. Disabled state: `--text-dim` label "AWAITING SIGNAL", no border highlight. Enabled state (all 9 digits filled): `--text` label "DIAL", `--bevel-hi` border, cursor `pointer`.

Pressing DIAL while disabled: nothing. No bluff dialog. Silence.

### 7.3 Dial sequence

Clicking DIAL starts the modem connection sequence. The DialerPane body clears and renders a monospace connection log, one line at a time, at the same 40-char/s pace as the installer:

```
INITIATING RELAY SEQUENCE...
DIALLING  [XXX-XXX-XXX]...
  ATZ
  OK
  ATDT[XXX-XXX-XXX]
  CONNECT 56000
HANDSHAKING...
  CARRIER DETECTED
  NEGOTIATING PROTOCOL...
  V.90 ESTABLISHED
LINE OPEN.
```

The modem handshake audio plays during this sequence — the full dial and negotiate. After "LINE OPEN." there is a 2 s silence. Then the phone rings (audio: two 1 s bursts at 440 Hz with 2 s silence between). It rings twice. Then it answers.

The TTS voice (Kokoro, telephone-filtered) speaks the payoff line. The line streams into a new message in CommsPane simultaneously. The player has reached the ending.

### 7.4 After the dial

The DialerPane shows:

```
CONNECTION ESTABLISHED
SESSION: [session ID, in-fiction 8-char hex]
DURATION: 00:00:14

[DISCONNECT]
```

`[DISCONNECT]` is cosmetic — clicking it shows the bluff dialog ("You can't hang up now. The line is open."). The connection stays "open" for the rest of the session.

---

## 8 — StatusBar

`--row-h` (1.75 rem). Left side: connection indicator — a blinking green dot `●` (1 s on/off) labelled "CONNECTED — relay.thehum.invalid" in `--text` `Courier New` 0.8125 rem. Right side: session elapsed time "SESSION: 00:14:32" counting up from Beat 1 start.

During the reading background, the left side shows the diegetic progress bar (§3.4). After `SYSTEM READY`, it reverts to the connection indicator.

The status strip never shows a real network status indicator. The blinking dot is always green regardless of actual connectivity.

---

## 9 — Timing reference

| Moment | Duration | Notes |
|---|---|---|
| Installer scan line | 40 chars/s | Character-by-character |
| Post-line pause | 200 ms | Before result suffix |
| Installer → READY pause | 400 ms | After final step |
| "Press any key" blink | 800 ms cycle | Waiting for dismissal |
| Modem handshake audio | ~6 s | Scripted oscillator sequence |
| Case-file stamp scroll | 800 ms | The one main animation |
| Input field slide-in | 300 ms | Part of stamp budget |
| `SYSTEM READY` hold | 1 200 ms | Before stamp begins |
| "X is typing…" → first token max | 10 s | Then fallback fires |
| Token stream rate | ~80 chars/s ±20% | Seeded variation per message |
| Attachment progress bar | 1 200 ms | CSS animation |
| "NEW FILE RECEIVED" banner | 3 s | Archive fragment delivery |
| Digit slot flash | 100 ms | Micro-motion on fill |
| Dial connection log | 40 chars/s | Same pace as installer |
| Silence before ring | 2 s | After "LINE OPEN." |
| Payoff ring | 2× (1 s ring, 2 s silence) | Then answer |

---

## 10 — Interaction model: what the player does

The player's actions are limited by design. This is not a point-and-click adventure.

| Action | Where | Effect |
|---|---|---|
| Type a message, press Enter | CommsPane input | Submitted to `GameCore.submit()` |
| Speak (mic enabled) | — | Transcribed → `GameCore.submit()` |
| Click an email row | InboxPane | Opens the email body |
| Click `[VIEW]` on an attachment | InboxPane | Navigates ArchivePane to the artefact |
| Click `[SRC]` / `[RENDERED]` | ArchivePane | Toggles view-source mode |
| Click `◄` / `►` | ArchivePane | Back / forward in in-fiction navigation |
| Click DIAL | DialerPane | Starts dial sequence (enabled only when all 9 digits filled) |
| Click the close button | Title bar | Bluff dialog (before camera moment) or camera permission request |
| Press any key | Installer READY screen | Dismisses installer |

That is the complete interaction surface. There is no inventory, no drag-and-drop, no right-click menu, no keyboard shortcuts for game actions (Chaaya Shortcuts covers only the help modal). The player reads, types, and dials.

---

## 11 — Surveillance feed panel (camera grant)

When the player grants the camera permission at Beat 7, a **surveillance feed panel** opens as a floating overlay inside the client window — not a separate browser window, not a full-screen takeover. It is a panel of `--cam-h` (11.25 rem) height docked at the bottom of the dialer column (never over the digits), with the same inset-bevel chrome as the other panels. Its recording dot uses `--signal`.

**Panel header:** "[ CAM — FEED 01 ]" in `VT323`. A blinking amber `●` to its left (1 s cycle), labelled "TRACKING" — purely diegetic, no real tracking.

**Content:** the player's own live video feed via `getUserMedia({video:true})`, rendered in a `<video>` element. No processing, no analysis. The image is desaturated to ~30% saturation via CSS `filter: saturate(0.3) contrast(1.1)` — surveillance-camera aesthetic.

A fake scan-line overlay sits above the video: a repeating linear gradient of 1 px black stripes at 12% opacity.

**When it appears:** at Beat 7, before the dial. It does not appear before then. If the player denies, the panel never appears, and the bluff line is delivered by the contact instead.

**Persistence:** the panel stays open through the dial sequence and the reveal (Beats 8–9). It closes when the player chooses "close the case" (the Escape ending) — the feed cuts to black before the screen cuts to black (one frame, no fade).

**If camera is denied / unavailable:** no panel. No gap in the layout. The bluff line (*"You hid your face. I've already heard your voice"* or *"Then I'll know you by your typing"*) is delivered by the contact through the normal CommsPane token stream.

---

## 12 — Users-online list (disappearance beat)

A compact presence strip sits at the top of CommsPane, above the message thread, 20 px tall. It shows the handles of contacts who are currently "online" as a horizontal list:

```
● torch042  ● spectre  ○ m0xie
```

Filled dot `●` in `--accent` = online. Empty dot `○` in `--text-dim` = offline (last seen: timestamp).

At the disappearance beat (R9.7), the ally's dot switches from `●` to `○` in one frame — no fade, no animation. Their handle stays in the list; it now shows their last-seen timestamp: *"torch042 — last seen 9:41 PM"*. The switch is instant because the 2002 cut-off was instant.

If the player hovers over an offline handle, a tooltip shows: *"last active: [timestamp]"*. For the vanished community members (not the contacts introduced this session), the timestamp is in 2002.

This strip is part of the CommsPane component and renders in all states. During the reading background, all community handles show as offline with 2002 timestamps.

The game's visual register (dark palette, small monospace text) is period-accurate but not accessible by default. The following are not negotiable:

- **Minimum contrast for body text** (`--text` on `--panel-bg`): 4.5:1. The spec palette passes; `--text-dim` is `#9090c8` (5.69:1 on `--panel-bg`, 4.59:1 on `--panel-edge`); do not darken it. `--alert` and `--verified` never carry text on `--panel-edge`. `shell/theme-contrast.test.ts` enforces this.
- **Keyboard navigation**: every interactive element (input field, buttons, tabs, email rows) is reachable by Tab. Focus indicator is a solid `--bevel-w` `--accent` outline (global `:focus-visible` in `theme.css`) — period-accurate, not the browser default.
- **Voicemail captions**: every Kokoro voice line has a simultaneous text transcript in CommsPane (the token stream is the transcript). No additional caption track needed — the text is the primary interface.
- **Motion**: the case-file stamp (§3.5) and the installer character stream are the only animations. Both respect `prefers-reduced-motion`: when set, the stamp is instant (no scroll, just replace) and the installer text appears instantly per line (no character-by-character).
- **Screen reader**: the game is not screen-reader compatible in the conventional sense — the diegetic UI deliberately obscures affordances. The README notes this plainly.

---

## 13 — Accessibility notes

The game's visual register (dark palette, small monospace text) is period-accurate but not accessible by default. The following are not negotiable:

- **Minimum contrast for body text** (`--text` on `--panel-bg`): 4.5:1. The spec palette passes; do not darken `--text-dim` further.
- **Keyboard navigation**: every interactive element (input field, buttons, tabs, email rows) is reachable by Tab. Focus indicator is a 1 px `--accent` outline — period-accurate, not the browser default.
- **Voicemail captions**: every Kokoro voice line has a simultaneous text transcript in CommsPane (the token stream is the transcript). No additional caption track needed — the text is the primary interface.
- **Motion**: the case-file stamp (§3.5) and the installer character stream are the only animations. Both respect `prefers-reduced-motion`: when set, the stamp is instant (no scroll, just replace) and the installer text appears instantly per line (no character-by-character).
- **Screen reader**: the game is not screen-reader compatible in the conventional sense — the diegetic UI deliberately obscures affordances. The README notes this plainly.

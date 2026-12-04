# Shell style: the visual register

Source of truth: `design.md` ("Early-2000s visual design rules") and `shell-ux.md`. `eslint-plugin-thehum` lints two things: `no-css-frameworks` and `approved-fonts-only`. The 3px radius cap and the no-SVG rule are enforced by `shell/panels/house-rules.test.ts`, not by lint.

## References

*Majestic* client, *Uplink*, WinAMP 2.x, AIM 4.x. The shell is the game client of 2001. It is not a desktop or window manager.

Beveled edges, inset panels, monospace body text, pixel-art iconography (text characters, Unicode box-drawing, inline PNG). No SVG icons. No `border-radius` above 3px. No CSS framework.

## Motion budget

Allowed motion (design.md, shell-ux.md). Everything else stays still.

- The **case-file stamp** (reading background to case start) and the **installer character stream**.
- The **reading-background fade-out** when the workers are ready: `ReadingBackground.svelte`, 1 500 ms linear (design.md, Reading background).
- The **status-strip fade** (spec; not yet in code) back to the normal strip after the 1 200 ms fragment attachment bar (shell-ux.md, section 3.4).
- Micro-motions: the 100 ms digit-slot flash and the 1 200 ms fragment attachment bar.
- Blinks, all `steps(1)`: the connected dot in `StatusBar` (2 s), the press-key prompt in `InstallerPane` (800 ms), its cursor (1 s), the caret in `CommsPane` (1 s), and the camera dot in `SurveillancePanel` (1 s).
- The **surveillance panel is cut, not faded**: it appears and disappears in one frame.
- No slides, parallax or hover animation. `shell/theme.css` turns all animation off under `prefers-reduced-motion`; the reading-background fade is set to none there as well.

## Colour (only these, from `shell/theme.css`)

| Token | Value |
|---|---|
| `--bg` | `#0a0a0a` |
| `--panel-bg` | `#1a1a2e` |
| `--panel-edge` | `#2a2a4a` |
| `--bevel-hi` | `#3a3a6a` |
| `--bevel-lo` | `#0d0d1f` |
| `--text` | `#c8c8e8` |
| `--text-dim` | `#9090c8` |
| `--accent` | `#9b8cff` |
| `--verified` | `#4a9a4a` |
| `--alert` | `#e86868` |
| `--signal` | `#e86868` (same value as `--alert`; camera and microphone recording dots only) |

Signal red (`--signal`, recording state only, design.md) is for a live microphone or camera. It is never used for the game's threats. Today `--alert` has the same value as `--signal` and is used for three in-shell failure notes: `.missing` in `InboxPane` (no image), `.bluff` in `DialerPane` (the hang-up bluff) and `.alert` in `InstallerPane` (3D acceleration unavailable). Use `--alert` for those and `--signal` only for a live mic or camera. No colour outside the table is used (no amber). Body text keeps a 4.5:1 contrast on `--panel-bg`. `--alert` and `--verified` never carry text on `--panel-edge` title bars. `shell/theme-contrast.test.ts` checks the pairs.

The frame is fluid (inset gutter, 96rem max) and sized in rem; the root steps 16/20/24/32 px by viewport. Panel bevels use two borders plus an outline for the inner line, never `box-shadow`. The ending is a cut to black, not a fade.

## Fonts (only these)

`'Courier New'`, `'Courier'`, `'VT323'` (local), `'Fixedsys Excelsior'` (local web font), `'Arial'`, `'Tahoma'`, `'Verdana'`.
`VT323` and `Fixedsys Excelsior` for labels. `Courier New` for body text.

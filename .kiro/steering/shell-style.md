# Shell style: the visual register

Source of truth: `design.md` ("Early-2000s visual design rules") and `shell-ux.md`. The `eslint-plugin-thehum` rules enforce the font list, radius cap and no-SVG rule.

## References

*Majestic* client, *Uplink*, WinAMP 2.x, AIM 4.x. The shell is the game client of 2001. It is not a desktop or window manager.

Beveled edges, inset panels, monospace body text, pixel-art iconography (text characters, Unicode box-drawing, inline PNG). No SVG icons. No `border-radius` above 3px. No CSS framework.

## Motion budget

- The **case-file stamp** (reading background to case start) and the **installer character stream** are the only animations. Both respect `prefers-reduced-motion`.
- The **surveillance panel is cut, not faded**: it appears and disappears in one frame.
- Micro-motions allowed by `shell-ux.md`: the 100 ms digit-slot flash, the 1 200 ms fragment attachment bar, the 1 s blinking connected dot.
- Everything else stays still. No fades, slides, parallax or hover animation.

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

Signal red (`--signal`, recording state only) is for a live microphone or camera. It is never used for errors or for the game's threats. Body text keeps a 4.5:1 contrast on `--panel-bg`. `--alert` and `--verified` never carry text on `--panel-edge` title bars. `shell/theme-contrast.test.ts` checks the pairs.

The frame is fluid (inset gutter, 96rem max) and sized in rem; the root steps 16/20/24/32 px by viewport. Panel bevels use two borders plus an outline for the inner line, never `box-shadow`. The ending is a cut to black, not a fade.

## Fonts (only these)

`'Courier New'`, `'Courier'`, `'VT323'` (local), `'Fixedsys Excelsior'` (local web font), `'Arial'`, `'Tahoma'`, `'Verdana'`.
`VT323` and `Fixedsys Excelsior` for labels. `Courier New` for body text.

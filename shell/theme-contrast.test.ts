import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('shell/theme.css', 'utf8');
const tok = (name: string): string => {
  const m = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!m) throw new Error(`token ${name} not found`);
  return m[1]!;
};

function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
export function ratio(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe('theme.css contrast (WCAG)', () => {
  // Text colour on the surfaces it is allowed on. --alert and --verified never sit on --panel-edge title bars.
  const pairs: [string, string][] = [
    ['--text', '--panel-bg'],
    ['--text-dim', '--panel-bg'],
    ['--accent', '--panel-bg'],
    ['--alert', '--panel-bg'],
    ['--verified', '--panel-bg'],
    ['--signal', '--panel-bg'],
    ['--text', '--panel-edge'],
    ['--text-dim', '--panel-edge'],
    ['--accent', '--panel-edge'],
    ['--text', '--bg'],
    ['--text-dim', '--bg'],
    ['--accent', '--bg'],
    ['--alert', '--bg'],
    ['--verified', '--bg'],
  ];
  it.each(pairs)('%s on %s is at least 4.5:1', (fg, bg) => {
    expect(ratio(tok(fg), tok(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it('--signal has the same value as --alert', () => {
    expect(tok('--signal')).toBe(tok('--alert'));
  });
});

describe('the menu bar is readable', () => {
  const app = readFileSync('shell/App.svelte', 'utf8');
  const rule = /\.menu \{[^}]*\}/.exec(app)?.[0] ?? '';
  it('menu text uses --text at 1rem, not the dim colour', () => {
    expect(rule).toMatch(/color:\s*var\(--text\);/);
    expect(rule).toMatch(/font-size:\s*1rem;/);
    expect(ratio(tok('--text'), tok('--panel-edge'))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the what-now strip is readable', () => {
  const bar = readFileSync('shell/StatusBar.svelte', 'utf8');
  const rule = /\.hint \{[^}]*\}/.exec(bar)?.[0] ?? '';
  it('uses --text on --panel-bg, at least 4.5:1', () => {
    expect(rule).toMatch(/color:\s*var\(--text\);/);
    expect(ratio(tok('--text'), tok('--panel-bg'))).toBeGreaterThanOrEqual(4.5);
  });
});

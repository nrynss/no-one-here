import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('shell/theme.css', 'utf8');

/** Every `selector { body }` rule, with the media query it sits in (if any). */
function rules() {
  const out: { media: string; selector: string; body: string }[] = [];
  const re = /(@media[^{]+)\{\s*([^{}]+)\{([^}]*)\}\s*\}|([^{}@]+)\{([^}]*)\}/g;
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(re)) {
    if (m[1]) out.push({ media: m[1].trim(), selector: m[2]!.trim(), body: m[3]! });
    else out.push({ media: '', selector: m[4]!.trim(), body: m[5]! });
  }
  return out;
}

describe('root step scale tokens', () => {
  const steps: [number, number][] = [[20, 1.25], [24, 1.5], [32, 2]];
  it.each(steps)('at the %ipx root step --ui-scale is %s', (px, scale) => {
    const r = rules().find((x) => x.media.startsWith('@media') && new RegExp(`font-size:\\s*${px}px`).test(x.body));
    expect(r, `media step for ${px}px`).toBeDefined();
    expect(r!.body).toMatch(new RegExp(`--ui-scale:\\s*${scale}\\b`));
  });

  it('the 32px step doubles the bevel', () => {
    const r = rules().find((x) => /font-size:\s*32px/.test(x.body))!;
    expect(r.body).toMatch(/--bevel-w:\s*2px/);
  });

  // The bug: a base value on :root out-ranks the same property set on html in a media query.
  it('base --ui-scale and --bevel-w are set on html, never on a higher-specificity selector', () => {
    for (const prop of ['--ui-scale', '--bevel-w']) {
      const base = rules().filter((x) => !x.media && x.body.includes(prop + ':'));
      expect(base.map((x) => x.selector), prop).toEqual(['html']);
    }
  });
});

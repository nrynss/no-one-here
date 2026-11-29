import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * ESLint cannot parse .svelte files yet (see eslint.config.js), so the house rules from design.md
 * are checked here for every panel component.
 */
const dir = join(__dirname, '..');
const walk = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.svelte') ? [join(d, e.name)] : []));
const files = walk(dir).map((f) => f.slice(dir.length + 1)); // App, StatusBar, panels, reading
const APPROVED = ['courier new', 'courier', 'vt323', 'fixedsys excelsior', 'arial', 'tahoma', 'verdana', 'monospace', 'sans-serif', 'serif', 'inherit'];

describe.each(files)('%s house rules', (file) => {
  const src = readFileSync(join(dir, file), 'utf8');
  it('imports no CSS framework', () => {
    const imports = [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
    for (const i of imports) expect(i).not.toMatch(/^(tailwindcss|bootstrap|bulma|foundation|uikit|materialize|@mui|@chakra-ui|antd)/);
  });
  it('has no border-radius above 3px', () => {
    for (const m of src.matchAll(/border-radius:\s*([\d.]+)(\w*)/g)) {
      if (Number(m[1]) === 0) continue;
      expect(m[2]).toBe('px'); // rem or em radii would slip past the cap
      expect(Number(m[1])).toBeLessThanOrEqual(3);
    }
  });
  it('uses only approved fonts', () => {
    for (const m of src.matchAll(/font-family:\s*([^;]+);/g)) {
      for (const f of m[1].split(',').map((x) => x.trim().replace(/['"]/g, '').toLowerCase())) expect(APPROVED).toContain(f);
    }
  });
  it('has no SVG', () => {
    expect(src).not.toMatch(/<svg|\.svg\b/i);
  });
  it('does not inject raw HTML or touch the network', () => {
    expect(src).not.toContain('{@html');
    expect(src).not.toMatch(/\bXMLHttpRequest|WebSocket|sendBeacon\b/);
  });
});

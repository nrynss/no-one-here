import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { mount, tick, unmount } from 'svelte';

const seen: Record<string, unknown>[] = [];
vi.mock('./StatusBar.svelte', () => ({
  default: (_anchor: unknown, props: Record<string, unknown>) => {
    seen.push(props);
  },
}));

const css = (f: string) => readFileSync(`shell/${f}`, 'utf8');

describe('App frame', () => {
  it('passes a sessionStart to the status bar so the clock can run', async () => {
    const { default: App } = await import('./App.svelte');
    document.body.innerHTML = '';
    const before = Date.now();
    const c = mount(App, { target: document.body });
    await tick();
    expect(seen).toHaveLength(0); // no status strip on the landing page
    (document.querySelector('.landing button') as HTMLButtonElement).click();
    await tick();
    const props = seen.at(-1)!;
    expect(typeof props.sessionStart).toBe('number');
    expect(props.sessionStart as number).toBeGreaterThanOrEqual(before);
    unmount(c);
  });

  it('is a fluid frame: inset to the viewport, 96rem max, no translate centring', () => {
    const app = css('App.svelte');
    const client = /\.client\s*\{([^}]*)\}/s.exec(app)![1];
    expect(client).toMatch(/position:\s*fixed/);
    expect(client).toMatch(/inset:\s*var\(--gutter\)/);
    expect(client).toMatch(/max-width:\s*96rem/);
    expect(client).not.toMatch(/translate|\bwidth:\s*\d+px|\bheight:\s*\d+px/);
    expect(app).not.toMatch(/translate\(/);
  });

  it('sizes the chrome rows in rem and lets the panels take the rest', () => {
    const app = css('App.svelte');
    const rem = (re: RegExp) => Number(re.exec(app)?.[1]);
    expect(rem(/\.title\s*\{[^}]*?height:\s*([\d.]+)rem/s)).toBe(1.5);
    expect(rem(/\.menu\s*\{[^}]*?height:\s*([\d.]+)rem/s)).toBe(1.25);
    expect(app).toMatch(/grid-template-rows:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*1fr\)/);
    expect(css('StatusBar.svelte')).toMatch(/\.status\s*\{[^}]*?height:\s*var\(--row-h\)/s);
    expect(css('theme.css')).toMatch(/--row-h:\s*1\.75rem/);
  });

  it('steps the root size 16 / 20 / 24 / 32 px', () => {
    const theme = css('theme.css');
    const sizes = [...theme.matchAll(/html\s*\{[^}]*?font-size:\s*(\d+)px/gs)].map((m) => Number(m[1]));
    expect(sizes).toEqual([16, 20, 24, 32]);
  });

  it('docks the camera and the close button in the dialer column, not over the archive', () => {
    const app = css('App.svelte');
    expect(app).toMatch(/\.dock\s*\{[^}]*grid-area:\s*dialer/s);
    expect(app).toMatch(/\.surveillance\s*\{[^}]*height:\s*var\(--cam-h\)/s);
    expect(/\.close-case\s*\{([^}]*)\}/s.exec(app)![1]).toMatch(/position:\s*static/);
  });

  it('ending is a cut: no animation and no off-token black', () => {
    const app = css('App.svelte');
    expect(app).not.toMatch(/@keyframes|animation:/);
    expect(app).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });
});

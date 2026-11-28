import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';

const seen: Record<string, unknown>[] = [];
vi.mock('./StatusBar.svelte', () => ({
  default: (_anchor: unknown, props: Record<string, unknown>) => {
    seen.push(props);
  },
}));

const css = (f: string) => readFileSync(`shell/${f}`, 'utf8');
const px = (src: string, re: RegExp) => Number(re.exec(src)?.[1]);

describe('App frame', () => {
  it('passes a sessionStart to the status bar so the clock can run', async () => {
    const { default: App } = await import('./App.svelte');
    document.body.innerHTML = '';
    const before = Date.now();
    const c = mount(App, { target: document.body });
    const props = seen.at(-1)!;
    expect(typeof props.sessionStart).toBe('number');
    expect(props.sessionStart as number).toBeGreaterThanOrEqual(before);
    unmount(c);
  });

  it('rows add up to the client height (no overflow)', () => {
    const app = css('App.svelte');
    const client = px(app, /\.client\s*\{[^}]*?height:\s*(\d+)px/s);
    const title = px(app, /\.title\s*\{[^}]*?height:\s*(\d+)px/s);
    const menu = px(app, /\.menu\s*\{[^}]*?height:\s*(\d+)px/s);
    const rows = /grid-template-rows:\s*(\d+)px\s+(\d+)px/.exec(app)!;
    const status = px(css('StatusBar.svelte'), /\.status\s*\{[^}]*?height:\s*(\d+)px/s);
    expect(title + menu + Number(rows[1]) + Number(rows[2]) + status).toBe(client);
  });
});

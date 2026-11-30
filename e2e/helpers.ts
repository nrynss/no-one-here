import { expect, type Page } from '@playwright/test';

/** Collects every request URL the page makes (incl. frames and workers). */
export function recordRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  return urls;
}

const TYPES: Record<string, RegExp> = { png: /^image\/png/, mp3: /^audio\/(mpeg|mp3)/, html: /^text\/html/, txt: /^text\/plain/ };

/**
 * Records every same-origin /artefacts/* response. Vite answers a missing path with index.html and status 200
 * (SPA fallback), so a bare status check cannot tell a real file from a missing one. `verdict` is "ok" only if
 * the status is 200, the content-type matches the extension, and the body is not the app shell.
 */
export function recordArtefacts(page: Page): Map<string, string> {
  const seen = new Map<string, string>();
  page.on('response', async (r) => {
    const path = new URL(r.url()).pathname;
    if (!path.startsWith('/artefacts/')) return;
    const type = r.headers()['content-type'] ?? '';
    const expected = TYPES[path.split('.').pop() ?? ''];
    let verdict = r.status() === 200 && !!expected && expected.test(type) ? 'ok' : `bad: ${r.status()} ${type}`;
    if (verdict === 'ok' && /^text\//.test(type) && (await r.text().catch(() => '')).includes('<div id="app">')) verdict = 'bad: app shell served instead of file';
    seen.set(path, verdict);
  });
  return seen;
}

export async function say(page: Page, text: string): Promise<void> {
  const box = page.locator('textarea');
  await expect(box).toBeEditable({ timeout: 40_000 });
  await expect(box).toHaveAttribute('aria-busy', 'false', { timeout: 40_000 }); // a draft is kept, not sent, while a contact types or speaks
  await box.fill(text);
  await box.press('Enter');
}

/** The landing page comes first. Press START, as a player does; the installer follows. */
export async function startGame(page: Page): Promise<void> {
  await page.getByRole('button', { name: '[ START ]' }).click();
}

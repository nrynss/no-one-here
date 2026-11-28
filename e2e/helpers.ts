import type { Page } from '@playwright/test';

/** Collects every request URL the page makes (incl. frames and workers). */
export function recordRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  return urls;
}

/** Status of every same-origin /artefacts/* response, keyed by path. Real files only: nothing is stubbed. */
export function recordArtefacts(page: Page): Map<string, number> {
  const seen = new Map<string, number>();
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/artefacts/')) seen.set(u.pathname, r.status());
  });
  return seen;
}

export async function say(page: Page, text: string): Promise<void> {
  const box = page.locator('textarea');
  await box.fill(text);
  await box.press('Enter');
}

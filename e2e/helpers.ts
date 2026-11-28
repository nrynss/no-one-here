import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Serves /artefacts/* from e2e/fixtures ONLY when public/artefacts has no such file.
 * Once the real G14b content lands on main, the real files win and the fixtures are not used.
 * Returns the list of paths that were served from fixtures, so the report can say so.
 */
export async function serveArtefactFixtures(page: Page): Promise<string[]> {
  const stubbed: string[] = [];
  await page.route('**/artefacts/**', async (route) => {
    const path = new URL(route.request().url()).pathname; // /artefacts/case-files/f3.html
    const real = join(here, '..', 'public', path);
    const fixture = join(here, 'fixtures', path);
    if (existsSync(real) || !existsSync(fixture)) return route.continue();
    stubbed.push(path);
    return route.fulfill({ path: fixture, contentType: path.endsWith('.png') ? 'image/png' : 'text/html' });
  });
  return stubbed;
}

/** Collects every request URL the page makes (incl. frames and workers). */
export function recordRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  return urls;
}

export async function say(page: Page, text: string): Promise<void> {
  const box = page.locator('textarea');
  await box.fill(text);
  await box.press('Enter');
}

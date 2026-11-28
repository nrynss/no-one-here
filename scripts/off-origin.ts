import type { BrowserContext } from 'playwright-core';

// True for a request that leaves the page's own origin. data: and blob: URLs stay on the page.
export function isOffOrigin(url: string, origin: string): boolean {
  if (url.startsWith('data:') || url.startsWith('blob:')) return false;
  return new URL(url).origin !== origin;
}

// Blocks and records every off-origin request from the page and its workers (R12.2, R3 offline).
// Call before the first navigation; read the list at the end and fail when it is not empty.
export async function guardOrigin(context: BrowserContext, origin: string): Promise<string[]> {
  const seen: string[] = [];
  const note = (url: string) => {
    if (isOffOrigin(url, origin) && !seen.includes(url)) seen.push(url);
  };
  context.on('request', (r) => note(r.url()));
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (!isOffOrigin(url, origin)) return route.continue();
    note(url);
    return route.abort('blockedbyclient');
  });
  return seen;
}

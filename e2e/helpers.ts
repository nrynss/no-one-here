import { expect, type Page } from '@playwright/test';
import { generate } from '../core/case/generator.js';
import { serialise } from '../core/save/index.js';
import type { SaveState } from '../core/case/types.js';
import { newSave } from '../shell/app/session.js';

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

export const box = (page: Page) => page.locator('textarea');
/** Every line a contact said (the player's own lines are `.msg.player`). */
export const theirs = (page: Page) => page.locator('.msg:not(.player) .text');
/** The dialer's filled digit slots. */
export const slots = (page: Page) => page.locator('[data-testid="slot"] .digit');

/** Per-case start: the harness URL and the line the contact opens with. Wakefield stays the default. */
export const CASES = {
  wakefield: { url: '/e2e/harness.html', opening: 'who is this?', pointer: 'the fax is in your inbox.', lastLine: 'tell me what it says, love.' },
  'night-desk': { url: '/e2e/harness.html?case=2', opening: "oh, you're here. sorry. it's been quiet.", pointer: 'have a look at the fax. go on.', lastLine: 'tell me what it says. go on.' },
} as const;
export type CaseKey = keyof typeof CASES;

export interface BeginOpts {
  /** The case to start. Default wakefield. A `url` argument to `begin` still wins. */
  caseId?: CaseKey;
  /** The player's first line. It is a real turn: any line starts the exchange and delivers F1. */
  first?: string;
  /** Runs after "who is this?" and before the first line (to set a harness control). */
  before?: (page: Page) => Promise<void>;
  /** Wait for the F1 pointer and ask lines (default). False leaves the first turn running. */
  settle?: boolean;
}

/** Installer, Beat 1 and the player's first line: the state a player is in when they first can type. F1 (the fax) is delivered. */
export async function begin(page: Page, url?: string, o: BeginOpts = {}): Promise<void> {
  const c = CASES[o.caseId ?? 'wakefield'];
  await page.goto(url ?? c.url);
  await startGame(page);
  await expect(page.getByText('Press any key to continue')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Space');
  await expect(page.getByText(c.opening)).toBeVisible({ timeout: 15_000 });
  await o.before?.(page);
  await say(page, o.first ?? 'hi torch042, i am here');
  if (o.settle === false) return;
  await expect(page.getByText(c.pointer)).toBeVisible();
  await expect(page.getByText(c.lastLine)).toBeVisible(); // the last scripted line of the F1 turn
  await expect(box(page)).toHaveAttribute('aria-busy', 'false');
}

/** The landing page comes first. Press START, as a player does; the installer follows. */
export async function startGame(page: Page): Promise<void> {
  await page.getByRole('button', { name: '[ START ]' }).click();
}

/** Delivered (in the player's panes) but not reported: the dialer stays empty. */
export const delivered = (...ids: string[]) => (st: SaveState) => {
  st.unlockedFragments.push(...ids);
  st.shownFacts.push('beat:guided', 'greeting');
};
/** Reported (found): each fills its dialer group. */
export const found = (...ids: string[]) => (st: SaveState) => {
  st.unlockedFragments.push(...ids);
  st.shownFacts.push('beat:guided', 'greeting', ...ids.map((i) => `found:${i}`));
};

/** Starts the game from a seed 0 save of the case (landing page, START, no installer) and waits for the comms box. */
export async function boot(page: Page, setup: (st: SaveState) => void = () => {}, beat = 3, caseId: CaseKey = 'wakefield'): Promise<void> {
  const st = newSave(caseId === 'wakefield' ? generate(0) : generate(0, caseId));
  st.currentBeat = beat;
  setup(st);
  await page.addInitScript((save) => localStorage.setItem('thehum:save', save), serialise(st));
  await page.goto(CASES[caseId].url);
  await startGame(page); // a saved case waits on the landing page until START
  await expect(box(page)).toHaveAttribute('aria-busy', 'false', { timeout: 40_000 });
}

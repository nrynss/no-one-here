// The turn lock, the interruption ladder, HELP and the seed default, through the real App.
// The harness TTS has a controllable end (window.__tts), so "the contact is speaking" can be held open.
import { expect, test, type Page } from '@playwright/test';
import { say, startGame } from './helpers.js';
import { readFileSync } from 'node:fs';
import { generate } from '../core/case/generator.js';
import { serialise } from '../core/save/index.js';
import { newSave } from '../shell/app/session.js';

// The plain-tier line for the n-th interruption of a role, read from the same data file the game uses.
const table = JSON.parse(readFileSync('core/case/seeds/wakefield/interrupts.json', 'utf8')) as Record<string, { lines: string[] }>;
const pick = (role: string, n: number): string | undefined => table[role]?.lines[n - 1];

const box = (page: Page) => page.locator('textarea');
const youCount = (page: Page) => page.locator('.msg.player').count();
const theirs = (page: Page) => page.locator('.msg:not(.player) .text');

interface BeginOpts {
  /** The player's first line. It is a real turn: any line starts the exchange and delivers F1. */
  first?: string;
  /** Runs after "who is this?" and before the first line (to set a harness control). */
  before?: (page: Page) => Promise<void>;
  /** Wait for the F1 pointer and ask lines (default). False leaves the first turn running. */
  settle?: boolean;
}

/** Installer, Beat 1 and the player's first line: the state a player is in when they first can type. F1 (the fax) is delivered. */
async function begin(page: Page, url = '/e2e/harness.html', o: BeginOpts = {}): Promise<void> {
  await page.goto(url);
  await startGame(page);
  await expect(page.getByText('Press any key to continue')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Space');
  await expect(page.getByText('who is this?')).toBeVisible({ timeout: 15_000 });
  await o.before?.(page);
  await say(page, o.first ?? 'hi torch042, i am here');
  if (o.settle === false) return;
  await expect(page.getByText('the fax is in your inbox.')).toBeVisible();
  await expect(page.getByText('tell me what it says, love.')).toBeVisible(); // the last scripted line of the F1 turn
  await expect(box(page)).toHaveAttribute('aria-busy', 'false');
}

/** The ack and F2 lines have been shown (their text is complete); the audio is still "playing". The box is open, the mic is shut. */
async function voicePlaying(page: Page): Promise<void> {
  await page.evaluate(() => (window.__tts.hold = true));
  await say(page, 'the fax says three one four');
  await expect(page.getByText('she left a voicemail.')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__tts.pending)).toBeGreaterThan(0);
}

/** A turn whose text is not complete: the first sound has not played, so the box is shut by the text alone. */
async function textPending(page: Page): Promise<void> {
  await page.evaluate(() => (window.__tts.gate = true));
  await say(page, 'the fax says three one four');
  await expect(box(page)).toHaveAttribute('aria-busy', 'true');
}

const endAudio = (page: Page) => page.evaluate(() => ((window.__tts.hold = false), window.__tts.end()));

test('the box opens when the text is complete, though the voice plays on; the mic stays paused until it ends', async ({ page }) => {
  await begin(page);
  await voicePlaying(page);
  await expect(box(page)).toHaveAttribute('aria-busy', 'false'); // the text is on screen: nobody is typing
  expect(await page.evaluate(() => window.__stt.paused)).toBe(true);
  await endAudio(page);
  await expect.poll(() => page.evaluate(() => window.__stt.paused)).toBe(false);
});

test('typing while locked adds no YOU message and changes no saved state', async ({ page }) => {
  await begin(page);
  await textPending(page);
  const you = await youCount(page);
  const saved = await page.evaluate(() => localStorage.getItem('thehum:save'));
  await box(page).press('x'); // the box takes the key: a draft is kept, not sent
  await box(page).press('Enter');
  await page.waitForTimeout(500);
  expect(await youCount(page)).toBe(you);
  expect(await box(page).inputValue()).toBe('x');
  expect(await page.evaluate(() => localStorage.getItem('thehum:save'))).toBe(saved);
  await page.evaluate(() => window.__tts.start());
  await expect(box(page)).toHaveAttribute('aria-busy', 'false');
});

test('first attempt: variant 1 of the speaking role, in its thread, after its message, once per window', async ({ page }) => {
  await begin(page);
  await voicePlaying(page);
  const line1 = pick('ally', 1)!;
  const hold = await page.evaluateHandle(() => window.__bridge.hold('torch042')); // shuts the box after the text, as a typing contact would
  await expect(box(page)).toHaveAttribute('aria-busy', 'true');
  await box(page).press('Enter');
  await page.waitForTimeout(500);
  await expect(theirs(page).last()).not.toHaveText(line1); // the line waits for the voice ahead of it
  await endAudio(page);
  await expect(theirs(page).last()).toHaveText(line1);
  await expect(theirs(page).filter({ hasText: 'she left a voicemail.' })).toHaveCount(1); // after the message it interrupts, not inside it
  const n = await theirs(page).count();
  await page.waitForTimeout(1700); // past the pane's own 1.5 s burst guard, same busy window
  await box(page).press('Enter');
  await box(page).press('Enter');
  await page.waitForTimeout(600);
  expect(await theirs(page).count()).toBe(n);
  await hold.evaluate((r) => (r as () => void)());
});

test('per role the lines climb, one per window, and after the last there is silence', async ({ page }) => {
  await begin(page);
  const lines = 10;
  for (let k = 1; k <= lines + 1; k++) {
    const hold = await page.evaluateHandle(() => window.__bridge.hold('torch042'));
    await expect(box(page)).toHaveAttribute('aria-busy', 'true');
    const n = await theirs(page).count();
    await box(page).press('Enter');
    if (k <= lines) await expect(theirs(page).last()).toHaveText(pick('ally', k)!);
    else {
      await page.waitForTimeout(700);
      expect(await theirs(page).count()).toBe(n); // the cap: no line
    }
    await hold.evaluate((r) => (r as () => void)());
    await expect(box(page)).toHaveAttribute('aria-busy', 'false');
    await page.waitForTimeout(1550); // the pane allows one attempt per 1.5 s
  }
});

test('a contact who has gone offline does not interrupt', async ({ page }) => {
  await begin(page);
  await say(page, 'the fax says three one four'); // F1 reported: F2 arrives
  await expect(page.getByText('she left a voicemail.')).toBeVisible();
  await say(page, 'she says nine seven one'); // F2 reported
  await say(page, 'where is the case file kept?'); // F3
  await expect(page.getByText('the site has it.')).toBeVisible();
  await say(page, 'zzz'); // the echo takes this turn
  await page.evaluate(() => (window.__tts.hold = true));
  await say(page, 'zzz'); // the next turn without a fragment: the ally is cut off and goes offline
  await expect.poll(() => page.evaluate(() => window.__tts.pending)).toBeGreaterThan(0);
  const hold = await page.evaluateHandle(() => window.__bridge.hold('torch042')); // the box is open once the text is done: shut it
  await expect(box(page)).toHaveAttribute('aria-busy', 'true');
  const n = await theirs(page).count();
  await box(page).press('Enter');
  await page.waitForTimeout(800);
  expect(await theirs(page).count()).toBe(n);
  await endAudio(page);
  await hold.evaluate((r) => (r as () => void)());
  // The dot goes offline once the cut-off message has been voiced: it was the ally who was cut off.
  await expect(page.getByRole('list', { name: 'Contacts' }).getByRole('listitem').filter({ hasText: 'torch042' })).toContainText('last seen');
});

test('a voice that never ends never strands typed play: the box is open, and a report is accepted after the voice cap', async ({ page }) => {
  await page.clock.install();
  await begin(page);
  await voicePlaying(page); // the voice is held and never ends
  await expect(box(page)).toHaveAttribute('aria-busy', 'false');
  const slots = page.locator('[data-testid="slot"] .digit');
  await expect(slots).toHaveCount(3);
  await say(page, 'she says nine seven one');
  // The line behind a stuck voice waits at most the 20 s voice cap, then the report is acknowledged.
  await expect(async () => {
    await page.clock.fastForward(21_000);
    await expect(slots).toHaveCount(6, { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await expect(box(page)).toHaveAttribute('aria-busy', 'false');
});

test('a spoken line while a contact talks is dropped; the mic is paused, then resumed and accepted', async ({ page }) => {
  await begin(page);
  await voicePlaying(page);
  expect(await page.evaluate(() => window.__stt.paused)).toBe(true);
  const you = await youCount(page);
  await page.evaluate(() => window.__stt.emit('what about the site'));
  await page.waitForTimeout(300);
  expect(await youCount(page)).toBe(you);
  await endAudio(page);
  await expect(box(page)).toHaveAttribute('aria-busy', 'false');
  await expect.poll(() => page.evaluate(() => window.__stt.paused)).toBe(false);
  await page.evaluate(() => window.__stt.emit('what about the site'));
  await expect(page.locator('.msg.player')).toHaveCount(you + 1);
});

test('the reveal keeps the box shut in the gaps between the voice lines', async ({ page }) => {
  // A save that already holds all three groups, so the dialer is ready.
  const st = newSave(generate(0));
  st.currentBeat = 7;
  st.unlockedFragments = ['F1', 'F2', 'F3'];
  await page.addInitScript((save) => localStorage.setItem('thehum:save', save), serialise(st));
  await page.goto('/e2e/harness.html');
  await page.getByRole('button', { name: 'DIAL' }).click({ timeout: 30_000 });
  await expect(page.getByText('CONNECTION ESTABLISHED')).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => {
    const w = window as unknown as { __open: boolean[]; __iv: number };
    w.__open = [];
    w.__iv = window.setInterval(() => {
      const t = document.body.textContent ?? '';
      if (t.includes('zero eight six') && !t.includes('now it is learning')) w.__open.push(document.querySelector('textarea')!.getAttribute('aria-busy') === 'false');
    }, 20);
  });
  await expect(page.getByText('now it is learning from you.')).toBeVisible({ timeout: 30_000 });
  const open = await page.evaluate(() => {
    const w = window as unknown as { __open: boolean[]; __iv: number };
    clearInterval(w.__iv);
    return w.__open;
  });
  expect(open.length).toBeGreaterThan(10); // the gaps were sampled
  expect(open.filter(Boolean)).toEqual([]); // never editable in a gap
});

test('a new player reaches every fragment with on-screen cues only (no keywords)', async ({ page }) => {
  await begin(page);
  const slots = page.locator('[data-testid="slot"] .digit');
  await expect(slots).toHaveCount(0); // F1 is delivered; nothing is found yet
  await expect(page.getByText(/FAX\[1\]/)).toBeVisible();
  // Each open lead is accepted by the floor on its fifth unaccepted turn; the archive follows the ladder (3 more).
  for (let i = 0; i < 30 && (await slots.count()) < 9; i++) await say(page, 'zzz');
  await expect(slots).toHaveCount(9, { timeout: 15_000 }); // nothing in the game needed a word the player was not shown
  await expect(page.getByRole('button', { name: 'DIAL' })).toBeEnabled();
});

test('a new fragment opens its mail and shows a NEW MAIL line in the comms pane', async ({ page }) => {
  await begin(page);
  await say(page, 'the fax says 314'); // F1 reported, F2 arrives: the voicemail transcript is mail
  await expect(page.getByRole('button', { name: /NEW MAIL/ })).toBeVisible();
  await expect(page.getByTestId('email-body')).toContainText('she');
  await expect(page.getByTestId('email-body')).toContainText('tell torch042 what she says'); // who must hear it
});

test('HELP opens a panel and closes again; the archive menu item focuses the archive', async ({ page }) => {
  await begin(page);
  await page.getByRole('button', { name: 'HELP' }).click();
  const help = page.getByRole('dialog', { name: 'Help' });
  await expect(help).toContainText('press DIAL');
  await help.getByRole('button', { name: /OK/ }).click();
  await expect(help).toHaveCount(0);
  await page.getByRole('button', { name: 'ARCHIVE' }).click();
  await expect(page.locator('[data-slot="archive"]')).toBeFocused();
});

const savedSeed = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('thehum:save') ?? '{}').seed);

test('a new player starts on seed 0 by default', async ({ page }) => {
  await begin(page); // Beat 1 ends with a save
  await expect.poll(() => savedSeed(page)).toBe(0);
});

test('?seed=5 still starts that case', async ({ page }) => {
  await begin(page, '/e2e/harness.html?seed=5');
  await expect.poll(() => savedSeed(page)).toBe(5);
});

test('when the watcher is the one talking, an attempt is answered by the watcher, in the watcher thread', async ({ page }) => {
  await begin(page, '/e2e/harness.html', { first: 'zzz' }); // F1 (a first line with nothing the echo could swap)
  await say(page, '314'); // F2
  await say(page, '971'); // F2 found (bare digits leave the echo nothing to swap, so the cut comes next)
  await say(page, 'zzz'); // the ally is cut off and the watcher takes over
  await page.evaluate(() => (window.__tts.hold = true));
  await say(page, 'zzz'); // the watcher's own line
  await expect.poll(() => page.evaluate(() => window.__tts.pending)).toBeGreaterThan(0);
  await page.evaluateHandle(() => window.__bridge.hold('spectre')); // the box is open once the text is done: shut it
  await expect(box(page)).toHaveAttribute('aria-busy', 'true');
  await box(page).press('Enter');
  await endAudio(page); // the interruption shows when its voice starts, after the line ahead of it
  await expect(theirs(page).last()).toHaveText(pick('watcher', 1)!);
  await expect(page.locator('.presence button.active')).toContainText('spectre'); // the thread on screen is the watcher's
});

test('an email fragment opens in the INBOX with a NEW MAIL line', async ({ page }) => {
  await begin(page, '/e2e/harness.html?seed=1'); // seed 1: F2 is an email
  for (let i = 0; i < 6; i++) await say(page, 'zzz'); // F1 at once, then the floor accepts it on the fifth turn and F2 arrives
  await expect(page.getByRole('button', { name: /NEW MAIL/ })).toBeVisible();
  await expect(page.getByTestId('email-body')).toContainText('Recovered: F2');
});

test('the site-pointer mail arrives when the voicemail group is reported, and opens with a NEW MAIL line', async ({ page }) => {
  await begin(page);
  await say(page, 'the fax says three one four'); // F1 found, F2 delivered
  await expect(page.getByTestId('email-body')).not.toContainText('the site went up');
  await say(page, 'she says nine seven one'); // F2 found
  await expect(page.getByTestId('email-body')).toContainText('the site went up');
  await expect(page.getByRole('button', { name: /NEW MAIL/ })).toBeVisible();
});

test('HELP takes focus on [ OK ] and gives it back to HELP when closed', async ({ page }) => {
  await begin(page);
  await page.getByRole('button', { name: 'HELP' }).click();
  await expect(page.getByRole('button', { name: /OK/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Help' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'HELP' })).toBeFocused();
});

test('the contact text is not in the page until its voice starts; the cue stays up', async ({ page }) => {
  // The next voice has not made a sound yet: the player's first line is a turn whose text waits for it.
  await begin(page, '/e2e/harness.html', { before: async (p) => void (await p.evaluate(() => (window.__tts.gate = true))), settle: false });
  await expect(box(page)).toHaveAttribute('aria-busy', 'true');
  await page.waitForTimeout(1000); // far more than the model needs; the mock answers at once
  await expect(page.getByText('the fax is in your inbox.')).toHaveCount(0);
  await expect(page.locator('.typing')).toBeVisible();
  await page.evaluate(() => window.__tts.start()); // the first sound plays
  await expect(page.getByText('the fax is in your inbox.')).toBeVisible();
  await expect(page.locator('.typing')).toHaveCount(0);
});

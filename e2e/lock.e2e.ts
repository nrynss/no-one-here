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

/** Installer, Beat 1, and the ally's opener: the state a player is in when they first can type. */
async function begin(page: Page, url = '/e2e/harness.html'): Promise<void> {
  await page.goto(url);
  await startGame(page);
  await expect(page.getByText('Press any key to continue')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Space');
  await expect(page.getByText('who is this?')).toBeVisible({ timeout: 15_000 });
  await say(page, 'nobody');
  await expect(page.getByText('are you there?')).toBeVisible();
  await expect(box(page)).toBeEditable();
}

/** The ally's reply has been shown; the audio is still "playing". Returns once the box is shut by the audio alone. */
async function lockedByAudio(page: Page): Promise<void> {
  await page.evaluate(() => (window.__tts.hold = true));
  await say(page, 'hi torch042, i am here');
  await expect(page.getByText('group 314 is on the fax.')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__tts.pending)).toBeGreaterThan(0);
  await expect(box(page)).toHaveJSProperty('readOnly', true);
}

const endAudio = (page: Page) => page.evaluate(() => ((window.__tts.hold = false), window.__tts.end()));

test('the box is shut from "typing" until the audio ends, then editable', async ({ page }) => {
  await begin(page);
  await lockedByAudio(page); // the text is on screen and typing is gone: only the audio is holding the lock
  await endAudio(page);
  await expect(box(page)).toBeEditable();
});

test('typing while locked adds no YOU message and changes no saved state', async ({ page }) => {
  await begin(page);
  await lockedByAudio(page);
  const you = await youCount(page);
  const saved = await page.evaluate(() => localStorage.getItem('thehum:save'));
  await box(page).press('x');
  await box(page).press('Enter');
  await page.waitForTimeout(500);
  expect(await youCount(page)).toBe(you);
  expect(await box(page).inputValue()).toBe('');
  expect(await page.evaluate(() => localStorage.getItem('thehum:save'))).toBe(saved);
});

test('first attempt: variant 1 of the speaking role, in its thread, after its message, once per window', async ({ page }) => {
  await begin(page);
  await lockedByAudio(page);
  const line1 = pick('ally', 1)!;
  const hold = await page.evaluateHandle(() => window.__bridge.hold('torch042')); // keeps the lock shut after the audio ends
  await box(page).press('x');
  await page.waitForTimeout(500);
  await expect(theirs(page).last()).not.toHaveText(line1); // the line waits for the voice ahead of it
  await endAudio(page);
  await expect(theirs(page).nth(-2)).toHaveText(line1); // the scripted "where to look" line comes after it
  await expect(theirs(page).nth(-3)).toContainText('read them back to front.'); // after the message it interrupts, not inside it
  const n = await theirs(page).count();
  await page.waitForTimeout(1700); // past the pane's own 1.5 s burst guard, same busy window
  await box(page).press('y');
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
    await expect(box(page)).toHaveJSProperty('readOnly', true);
    const n = await theirs(page).count();
    await box(page).press('x');
    if (k <= lines) await expect(theirs(page).last()).toHaveText(pick('ally', k)!);
    else {
      await page.waitForTimeout(700);
      expect(await theirs(page).count()).toBe(n); // the cap: no line
    }
    await hold.evaluate((r) => (r as () => void)());
    await expect(box(page)).toBeEditable();
    await page.waitForTimeout(1550); // the pane allows one attempt per 1.5 s
  }
});

test('a contact who has gone offline does not interrupt', async ({ page }) => {
  await begin(page);
  await say(page, 'hi torch042, i am here'); // F1
  await expect(page.getByText('group 314 is on the fax.')).toBeVisible();
  await say(page, 'the fax says three one four'); // F1 reported: F2 arrives
  await expect(page.getByText('she left a voicemail.')).toBeVisible();
  await say(page, 'she says nine seven one'); // F2 reported
  await say(page, 'where is the case file kept?'); // F3
  await expect(page.getByText('the site has it.')).toBeVisible();
  await say(page, 'zzz'); // the echo takes this turn
  await page.evaluate(() => (window.__tts.hold = true));
  await say(page, 'zzz'); // the next turn without a fragment: the ally is cut off and goes offline
  await expect.poll(() => page.evaluate(() => window.__tts.pending)).toBeGreaterThan(0);
  await expect(box(page)).toHaveJSProperty('readOnly', true);
  const n = await theirs(page).count();
  await box(page).press('x');
  await page.waitForTimeout(800);
  expect(await theirs(page).count()).toBe(n);
  await endAudio(page);
  // The dot goes offline once the cut-off message has been voiced: it was the ally who was cut off.
  await expect(page.getByRole('list', { name: 'Contacts' }).getByRole('listitem').filter({ hasText: 'torch042' })).toContainText('last seen');
});

test('the watchdog frees the box when the voice never ends', async ({ page }) => {
  await page.clock.install();
  await begin(page);
  await lockedByAudio(page);
  // Past the 30 s stall and the 75 s cap. The ally's follow-up line is stuck behind the same dead voice, so it may take a second jump.
  await expect(async () => {
    await page.clock.fastForward(76_000);
    await expect(box(page)).toBeEditable({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
});

test('a spoken line while a contact talks is dropped; the mic is paused, then resumed and accepted', async ({ page }) => {
  await begin(page);
  await lockedByAudio(page);
  expect(await page.evaluate(() => window.__stt.paused)).toBe(true);
  const you = await youCount(page);
  await page.evaluate(() => window.__stt.emit('what about the site'));
  await page.waitForTimeout(300);
  expect(await youCount(page)).toBe(you);
  await endAudio(page);
  await expect(box(page)).toBeEditable();
  await page.waitForTimeout(500); // the ally's "where to look" line follows and takes its own short hold
  await expect(box(page)).toBeEditable();
  expect(await page.evaluate(() => window.__stt.paused)).toBe(false);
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
      if (t.includes('zero eight six') && !t.includes('now it is learning')) w.__open.push(!document.querySelector('textarea')!.readOnly);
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
  await say(page, 'zzz');
  await say(page, 'zzz');
  await say(page, 'zzz');
  await expect(slots).not.toHaveCount(0); // the first fragment is in by the third line at the latest
  await expect(page.getByText(/FAX\[1\]/)).toBeVisible();
  // Each open lead is accepted by the floor on its fifth unaccepted turn; the archive follows the ladder (3 more).
  for (let i = 0; i < 11; i++) await say(page, 'zzz');
  await expect(slots).toHaveCount(9, { timeout: 15_000 }); // nothing in the game needed a word the player was not shown
  await expect(page.getByRole('button', { name: 'DIAL' })).toBeEnabled();
});

test('a new fragment opens its mail and shows a NEW MAIL line in the comms pane', async ({ page }) => {
  await begin(page);
  await say(page, 'hi torch042, i am here');
  await say(page, 'the fax says 314'); // F1 reported, F2 arrives: the voicemail transcript is mail
  await expect(page.getByRole('button', { name: /NEW MAIL/ })).toBeVisible();
  await expect(page.getByTestId('email-body')).toContainText('she');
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
  await begin(page);
  await say(page, 'zzz'); // F1
  await say(page, '314'); // F2
  await say(page, '971'); // F2 found (bare digits leave the echo nothing to swap, so the cut comes next)
  await say(page, 'zzz'); // the ally is cut off and the watcher takes over
  await page.evaluate(() => (window.__tts.hold = true));
  await say(page, 'zzz'); // the watcher's own line
  await expect.poll(() => page.evaluate(() => window.__tts.pending)).toBeGreaterThan(0);
  await expect(box(page)).toHaveJSProperty('readOnly', true);
  await box(page).press('x');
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

test('the site-pointer mail that arrives with the fax also opens with a NEW MAIL line', async ({ page }) => {
  await begin(page);
  await say(page, 'hi torch042, i am here'); // F1 (fax) brings torch042's site-pointer mail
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
  await begin(page);
  await page.evaluate(() => (window.__tts.gate = true)); // the next voice has not made a sound yet
  await say(page, 'hi torch042, i am here');
  await expect(box(page)).toHaveJSProperty('readOnly', true);
  await page.waitForTimeout(1000); // far more than the model needs; the mock answers at once
  await expect(page.getByText('group 314 is on the fax.')).toHaveCount(0);
  await expect(page.locator('.typing')).toBeVisible();
  await page.evaluate(() => window.__tts.start()); // the first sound plays
  await expect(page.getByText('group 314 is on the fax.')).toBeVisible();
  await expect(page.locator('.typing')).toHaveCount(0);
});

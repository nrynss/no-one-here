// Episode 2 (Night Desk). The real App on the scripted cast engine, a guest, a fake camera. ?case=2 selects the case.
// Four beats, the dial, the ring-back, the reveal, the close. Then the paths around it: let it ring, deny the camera,
// Long Night, a reload after the fourth group, and ?case=2 asked over an open Wakefield save.
import { expect, test, type Page } from '@playwright/test';
import { begin, boot, box, found, recordArtefacts, recordRequests, say, slots, startGame } from './helpers.js';
import type { SaveState } from '../core/case/types.js';
import { generate } from '../core/case/generator.js';
import { serialise } from '../core/save/index.js';
import { newSave } from '../shell/app/session.js';

const status = (page: Page) => page.getByTestId('desk-status');
const digits = async (page: Page) => (await slots(page).allTextContents()).join('');
const inbox = (page: Page) => page.getByRole('list', { name: 'Messages' });

test('night desk: the typed run reaches the Escape ending, the fourth group fills slot 2, and nothing leaves the tab', async ({ page, context }) => {
  const artefacts = recordArtefacts(page);
  const requests = recordRequests(page);
  await begin(page, undefined, { caseId: 'night-desk' });
  await expect(slots(page)).toHaveCount(0); // delivered is not found
  expect(await context.cookies()).toEqual([]);
  await expect(status(page)).toHaveText('DESK'); // no count before the roll call

  // Beat 1: the fax. The decoy 217 is struck through on the image; reporting a wrong group fills nothing.
  await page.getByRole('button', { name: /Open fax/ }).click();
  await expect(page.getByTestId('fax-viewer').locator('img')).toBeVisible();
  await expect.poll(() => artefacts.get('/artefacts/night-desk/fax-f1.png')).toBe('ok');
  await say(page, 'it says two one seven');
  await page.waitForTimeout(500);
  await expect(slots(page)).toHaveCount(0);
  await say(page, 'it says four oh three');
  await expect(slots(page)).toHaveCount(3);
  await expect(page.getByTestId('confirm')).toHaveText('Fax group confirmed');
  await expect(page.locator('.glabel')).toHaveText(['1 OF 4', '2 OF 4', '3 OF 4', '4 OF 4']);

  // Beat 2: the voicemail, with its transcript in the inbox.
  await expect(inbox(page)).toContainText('Voicemail (1 new message)');
  await expect.poll(() => artefacts.get('/artefacts/night-desk/voicemail-f2.mp3')).toBe('ok');
  await say(page, 'she says six two zero');
  await expect(slots(page)).toHaveCount(6);
  await expect(page.getByTestId('confirm')).toHaveText('Voicemail group confirmed');

  // Beat 3: the desk page. The visible page names room 311; the source holds the group.
  await say(page, 'where is the log kept?');
  await page.getByRole('button', { name: /Open archive/ }).click();
  await expect(page.getByTestId('url-bar')).toHaveText(/night-desk\/desk-rota\.html/);
  await expect.poll(() => artefacts.get('/artefacts/night-desk/desk-rota.html')).toBe('ok');
  await page.getByRole('button', { name: 'View source' }).click();
  await expect(page.getByTestId('source')).toContainText('extension 977');
  await say(page, 'the page says nine seven seven');
  await expect(slots(page)).toHaveCount(9);
  await expect(page.getByTestId('confirm')).toHaveText('Archive group confirmed');

  // Beat 4: mail. The header hop is built in the tab from the player's own clock.
  await say(page, 'is there any mail?');
  await page.getByRole('button', { name: /Open mail/ }).click();
  await page.getByRole('button', { name: '[ VIEW HEADERS ]' }).click();
  await expect(page.getByText('X-Desk-Ext: 158')).toBeVisible();
  await expect(page.getByText(/Received: from seat-2 by desk;/)).toBeVisible();
  await say(page, 'the headers say one five eight');
  await expect(slots(page)).toHaveCount(12);
  await expect(page.getByTestId('confirm')).toHaveText('Mail group confirmed');
  // Slots fill by position, clock order: voicemail 00:07, mail 01:19, fax 02:41, archive 03:58.
  expect(await digits(page)).toBe('620158403977');

  // Final act. The roll call, then the silence, then DIAL: the camera, then the real dial and the ring-back.
  await expect(status(page)).toHaveText('DESK: 1 ON SHIFT', { timeout: 30_000 });
  const dial = page.getByRole('button', { name: 'DIAL' });
  await dial.click(); // in the silence this asks for the camera
  const cam = page.getByLabel('Camera feed');
  await expect(cam).toBeVisible({ timeout: 60_000 });
  await expect(cam.locator('video')).toHaveJSProperty('paused', false);
  await dial.click();
  await expect(page.getByTestId('incoming')).toHaveText('INCOMING', { timeout: 30_000 });
  await page.getByRole('button', { name: '[ ANSWER ]' }).click();
  await expect(page.getByTestId('url-bar')).toHaveText(/night-desk\/reveal-thread\.html/, { timeout: 60_000 });
  await expect.poll(() => artefacts.get('/artefacts/night-desk/reveal-thread.html')).toBe('ok');

  // Escape: close the desk.
  await page.getByRole('button', { name: '[ CLOSE THE DESK ]' }).click({ timeout: 60_000 });
  await expect(page.locator('.ending[data-ending="held"]')).toContainText(/seat/, { timeout: 15_000 });
  const store = await page.evaluate(() => ({ save: localStorage.getItem('thehum:save'), closed: localStorage.getItem('thehum:closed'), done: localStorage.getItem('thehum:done') }));
  expect(store.save).toBeNull();
  expect(JSON.parse(store.closed!)).toEqual({ seed: 0, caseId: 'night-desk' });
  expect(JSON.parse(store.done!)).toEqual(['night-desk']);

  const origin = new URL(page.url()).origin;
  expect(requests.filter((u) => !u.startsWith('data:') && !u.startsWith('blob:') && new URL(u).origin !== origin)).toEqual([]);
  expect([...artefacts].filter(([, verdict]) => verdict !== 'ok')).toEqual([]);
});

/** Seeds localStorage once per tab (a reload must keep what the game wrote, not the seed). */
async function seedOnce(page: Page, entries: Record<string, string>): Promise<void> {
  await page.addInitScript((e) => {
    if (sessionStorage.getItem('e2e-seeded')) return;
    sessionStorage.setItem('e2e-seeded', '1');
    for (const [k, v] of Object.entries(e)) localStorage.setItem(k, v);
  }, entries);
}
const deskSave = (setup: (st: SaveState) => void, beat = 3): string => {
  const st = newSave(generate(0, 'night-desk'));
  st.currentBeat = beat;
  setup(st);
  return serialise(st);
};
/** Gets from the READY dialer to the INCOMING ring-back. The first DIAL in the silence asks for the camera. */
async function dialToIncoming(page: Page): Promise<void> {
  const dial = page.getByRole('button', { name: 'DIAL' });
  await expect(dial).toBeEnabled({ timeout: 40_000 });
  await dial.click();
  await expect(page.getByTestId('incoming')).toHaveText('INCOMING', { timeout: 60_000 });
}

test('night desk: let it ring. Nobody presses ANSWER, the voice answers anyway, and the reveal and close offer follow', async ({ page }) => {
  await boot(page, found('F1', 'F2', 'F3', 'F4'), 3, 'night-desk');
  await expect(slots(page)).toHaveCount(12);
  await dialToIncoming(page);
  // No click. The ring-back runs out, the voice picks up, the reveal thread opens.
  await expect(page.getByTestId('url-bar')).toHaveText(/night-desk\/reveal-thread\.html/, { timeout: 90_000 });
  await expect(page.getByRole('button', { name: '[ CLOSE THE DESK ]' })).toBeVisible({ timeout: 90_000 });
});

test('night desk: deny the camera. The bluff line comes, no feed shows, and the dial goes on the same way', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
  });
  await boot(page, found('F1', 'F2', 'F3'), 3, 'night-desk'); // the fourth is reported live: a resume skips the camera step
  await say(page, 'is there any mail?');
  await say(page, 'the headers say one five eight');
  await expect(slots(page)).toHaveCount(12);
  await expect(status(page)).toHaveText('DESK: 1 ON SHIFT', { timeout: 30_000 });
  const dial = page.getByRole('button', { name: 'DIAL' });
  await expect(dial).toBeEnabled({ timeout: 40_000 });
  await dial.click();
  await expect(page.getByText("that's all right. the desk knows where you are.")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.cam:not([hidden])')).toHaveCount(0);
  await dial.click();
  await expect(page.getByTestId('incoming')).toHaveText('INCOMING', { timeout: 30_000 });
  await page.getByRole('button', { name: '[ ANSWER ]' }).click();
  await expect(page.getByTestId('url-bar')).toHaveText(/night-desk\/reveal-thread\.html/, { timeout: 60_000 });
});

test('night desk: Long Night. A closed desk resumes with the voice, no installer, no close button, and the save stays empty', async ({ page }) => {
  const requests = recordRequests(page);
  await seedOnce(page, { 'thehum:closed': JSON.stringify({ seed: 0, caseId: 'night-desk' }), 'thehum:done': JSON.stringify(['night-desk']) });
  await page.goto('/e2e/harness.html?case=2');
  await expect(page.getByText('you came back. the phone was ringing the whole time.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("i didn't pick up. i kept the chair.")).toBeVisible();
  await expect(page.getByText('Press any key to continue')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '[ CLOSE THE DESK ]' })).toHaveCount(0);
  const store = await page.evaluate(() => ({ save: localStorage.getItem('thehum:save'), closed: localStorage.getItem('thehum:closed') }));
  expect(store.save).toBeNull();
  expect(JSON.parse(store.closed!)).toEqual({ seed: 0, caseId: 'night-desk' });
  const origin = new URL(page.url()).origin;
  expect(requests.filter((u) => !u.startsWith('data:') && !u.startsWith('blob:') && new URL(u).origin !== origin)).toEqual([]);
});

test('night desk: reload after the fourth group. The dialer still has all twelve digits and DIAL still works', async ({ page }) => {
  await seedOnce(page, { 'thehum:save': deskSave(found('F1', 'F2', 'F3')) }); // the fourth is delivered below, as a player reports it
  await page.goto('/e2e/harness.html?case=2');
  await startGame(page);
  await expect(box(page)).toHaveAttribute('aria-busy', 'false', { timeout: 40_000 });
  await expect(slots(page)).toHaveCount(9);
  await say(page, 'is there any mail?');
  await say(page, 'the headers say one five eight');
  await expect(slots(page)).toHaveCount(12);
  await expect(status(page)).toHaveText('DESK: 1 ON SHIFT', { timeout: 30_000 });

  await page.reload();
  await startGame(page);
  await expect(slots(page)).toHaveCount(12, { timeout: 40_000 });
  expect(await digits(page)).toBe('620158403977');
  await dialToIncoming(page); // a reload lands at the READY dialer, not stuck behind a missing fifth group
  await page.getByRole('button', { name: '[ ANSWER ]' }).click();
  await expect(page.getByTestId('url-bar')).toHaveText(/night-desk\/reveal-thread\.html/, { timeout: 60_000 });
  await expect(page.getByRole('button', { name: '[ CLOSE THE DESK ]' })).toBeVisible({ timeout: 90_000 });
});

test('night desk: ?case=2 over an open Wakefield save shows the notice once and changes nothing in the save', async ({ page }) => {
  const wake = newSave(generate(0));
  wake.currentBeat = 3;
  wake.unlockedFragments = ['F1'];
  wake.shownFacts = ['beat:guided', 'greeting', 'found:F1'];
  const saved = serialise(wake);
  await seedOnce(page, { 'thehum:save': saved });
  await page.goto('/e2e/harness.html?case=2');
  await expect(page.getByText('a wakefield case is already open. close it first.')).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => localStorage.getItem('thehum:save'))).toBe(saved);
  await page.getByRole('button', { name: '[ START ]' }).click();
  // Wakefield resumes: its contact, its three-group dialer, 3 slots filled by F1.
  await expect(page.locator('.contacts .handle').first()).toHaveText('torch042', { timeout: 40_000 });
  await expect(page.locator('.glabel')).toHaveText(['1 OF 3', '2 OF 3', '3 OF 3']);
  await expect(status(page)).toHaveCount(0);
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('thehum:save')))!).caseId).toBeUndefined();
});

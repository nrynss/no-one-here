// The mic button, its states, speech while a contact talks, and the "what now" strip, through the real App.
// The harness mic opens at once and drops transcripts while paused, like the real client (see e2e/harness.ts).
import { expect, test, type Page } from '@playwright/test';
import { say, startGame } from './helpers.js';

const box = (page: Page) => page.locator('textarea');
const hint = (page: Page) => page.getByTestId('hint');

async function toBeat1Line(page: Page): Promise<void> {
  await page.goto('/e2e/harness.html');
  await startGame(page);
  await expect(page.getByText('Press any key to continue')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Space');
  await expect(page.getByText('who is this?')).toBeVisible({ timeout: 15_000 });
}
async function begin(page: Page): Promise<void> {
  await toBeat1Line(page);
  await say(page, 'hi torch042, i am here'); // the first line is a real turn: F1 (the fax) and its pointer
  await expect(page.getByText('tell me what it says, love.')).toBeVisible();
  await expect(box(page)).toBeEditable();
}

test('F1 F3: the box says how to talk; [ MIC ] turns the mic on and a spoken line reaches the chat', async ({ page }) => {
  await begin(page);
  await expect(box(page)).toHaveAttribute('placeholder', 'type, or press [ MIC ] to talk');
  await expect(page.locator('.mic-line')).toContainText('mic off');
  await page.getByRole('button', { name: '[ MIC ]' }).click();
  await expect(page.locator('.mic-line')).toContainText('mic on — listening');
  await expect(box(page)).toHaveAttribute('placeholder', 'type or speak…');
  await page.evaluate(() => window.__stt.emit('hello'));
  await expect(page.locator('.msg.player .text').last()).toHaveText('hello');
});

test('F3: the label says paused while a contact talks and listening after', async ({ page }) => {
  await begin(page);
  await page.getByRole('button', { name: '[ MIC ]' }).click();
  await expect(page.locator('.mic-line')).toContainText('listening');
  await page.evaluate(() => ((window as unknown as { h: () => void }).h = window.__bridge.hold('torch042')));
  await expect(page.locator('.mic-line')).toContainText('mic paused — they are talking');
  await expect(hint(page)).toHaveText('torch042 is talking. wait.');
  await page.evaluate(() => (window as unknown as { h: () => void }).h());
  await expect(page.locator('.mic-line')).toContainText('mic on — listening');
});

test('F4: a line heard while a contact talks gets a notice and an authored answer, and is not read', async ({ page }) => {
  await begin(page);
  await page.getByRole('button', { name: '[ MIC ]' }).click();
  await page.evaluate(() => window.__bridge.hold('torch042'));
  await expect(page.locator('.mic-line')).toContainText('paused');
  const you = await page.locator('.msg.player').count();
  const theirs = await page.locator('.msg:not(.player)').count();
  await page.evaluate(() => ((window.__stt.paused = false), window.__stt.emit('dial'))); // the gap before the real client pauses
  await expect(page.locator('.notice:not(.mail)')).toHaveText('(they are still talking. wait.)');
  await expect(page.locator('.msg:not(.player)')).toHaveCount(theirs + 1);
  expect(await page.locator('.msg.player').count()).toBe(you);
});

test('F6: after Beat 1 line the strip says to reply; a delivered fax shows its cue, then what to do with it', async ({ page }) => {
  await toBeat1Line(page);
  await expect(hint(page)).toHaveText('reply to torch042: say hi, or ask who it is. [ MIC ] to speak.', { timeout: 20_000 });
  await say(page, 'hi torch042, i am here');
  await expect(page.getByText('tell me what it says, love.')).toBeVisible();
  await expect(box(page)).toBeEditable();
  await expect(hint(page)).toHaveText(/a fax came through/); // F1 landed: its cue outranks the cold-open mail
  await page.getByRole('tab', { name: /FAX/ }).click();
  await page.locator('[role="tabpanel"] button').first().click(); // the fax itself, opened from the INBOX pane, ends the cue
  await expect(hint(page)).toHaveText('read the fax. tell torch042 the group on it.');
});

test('F9: NEW MAIL stays on screen until the INBOX is opened', async ({ page }) => {
  await begin(page);
  await expect(page.locator('.notice.mail')).toHaveText('✉ NEW MAIL — see INBOX'); // torch042's cold-open mail
  await page.evaluate(() => window.__bridge.hold('torch042')); // other lines come and go
  await page.waitForTimeout(1500);
  await expect(page.locator('.notice.mail')).toBeVisible();
  await page.getByRole('tab', { name: /FAX/ }).click();
  await expect(page.locator('.notice.mail')).toHaveCount(0);
});

test('F7: HELP carries the talk lines and the menu text is readable', async ({ page }) => {
  await begin(page);
  await page.getByRole('button', { name: 'HELP' }).click();
  await expect(page.getByRole('dialog', { name: 'Help' })).toContainText('talk: press [ MIC ] and speak.');
  const m = await page.locator('nav.menu').evaluate((e) => ({ c: getComputedStyle(e).color, s: getComputedStyle(e).fontSize }));
  expect(m.c).toBe('rgb(200, 200, 232)');
  expect(parseFloat(m.s)).toBeGreaterThanOrEqual(16);
});

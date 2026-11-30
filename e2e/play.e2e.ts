// Task 11.10. Seed 0 (Case WAKEFIELD), a guest (no account), the real App on a scripted cast engine.
import { expect, test } from '@playwright/test';
import { recordArtefacts, recordRequests, say, startGame } from './helpers.js';

test('seed 0: the correct solution path reaches the Escape ending as a guest', async ({ page, context }) => {
  const artefacts = recordArtefacts(page);
  const requests = recordRequests(page);

  await page.goto('/e2e/harness.html?seed=0');

  // Installer, then any key.
  await startGame(page);
  await expect(page.getByText('Press any key to continue')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Space');

  // Beat 1 is scripted up to the player's first line: cold-open email, then "who is this?".
  await expect(page.getByText('who is this?')).toBeVisible({ timeout: 15_000 });
  const slots = page.locator('[data-testid="slot"] .digit');
  await expect(slots).toHaveCount(0);

  // The first line is a real turn: greeting -> F1 (fax). The contact points at it and asks what it says.
  await say(page, 'hi torch042, i am here');
  await expect(page.getByText('the fax is in your inbox.')).toBeVisible();
  await expect(page.getByText('have a look at the fax. go on.')).toBeVisible();
  await expect(page.getByText(/FAX\[1\]/)).toBeVisible();
  await expect(slots).toHaveCount(0); // delivered is not found: the dialer waits for the player's report
  // torch042's authored cold-open mail lands in the inbox, from the real file.
  const inbox = page.getByRole('list', { name: 'Messages' });
  await expect(inbox).toContainText('oh thank god');
  expect(artefacts.get('/artefacts/wakefield/emails/torch042-cold-open.txt')).toBe('ok');

  // The archive pane opens on its real landing page, not a blank page or a 404.
  await expect(page.getByTestId('url-bar')).toHaveText('http://archive.thehum.invalid/index.html');
  await expect(page.frameLocator('iframe[title="Archive page"]').getByText('Index of /wakefield')).toBeVisible();
  await expect.poll(() => artefacts.get('/artefacts/index.html')).toBe('ok');

  await expect(inbox).not.toContainText('the site went up'); // the site-pointer mail waits for F2 found, not F1 delivered
  await page.getByRole('tab', { name: /FAX/ }).click();
  await page.getByRole('list', { name: 'Faxes' }).getByRole('button').first().click();
  await expect(page.getByTestId('fax-viewer').locator('img')).toHaveJSProperty('complete', true);
  expect(await page.getByTestId('fax-viewer').locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await expect.poll(() => artefacts.get('/artefacts/wakefield/fax-f1.png')).toBe('ok');
  await expect(page.getByTestId('fax-viewer')).not.toContainText('NO IMAGE');
  await page.getByRole('tab', { name: /INBOX/ }).click();

  // F2 (voicemail, group 971): it arrives when the player reports the fax group, and that group fills the dialer.
  await say(page, 'the fax says three one four');
  await expect(page.getByText('yes. that\'s the one, love.')).toBeVisible();
  await expect(page.getByText('she left a voicemail.')).toBeVisible();
  await expect(slots).toHaveCount(3);
  await expect(inbox).not.toContainText('the site went up');
  await expect(inbox).toContainText('Voicemail (1 new message)'); // transcript in the inbox, so the clue works without sound
  await expect.poll(() => artefacts.get('/artefacts/wakefield/voicemail-f2.mp3')).toBe('ok');

  // The voicemail group is reported (F2 found); the archive opens once the player asks where the file is kept.
  await say(page, 'she says nine seven one');
  await expect(slots).toHaveCount(6);
  await expect(inbox).toContainText('the site went up'); // F2 found: the archive lead appears
  await expect.poll(() => artefacts.get('/artefacts/wakefield/emails/torch042-site-pointer.txt')).toBe('ok');
  // F3: the archive page. The group is in a comment, so the player views the source.
  await say(page, 'where is the case file kept?');
  await page.getByRole('button', { name: /Open archive/ }).click(); // delivered is not opened: the chip under the line takes the player there
  await expect(page.getByText('NEW FILE RECEIVED')).toBeVisible();
  await expect(page.getByTestId('url-bar')).toHaveText(/wakefield\/case-files-f3\.html/);
  await page.getByRole('button', { name: 'View source' }).click();
  await expect(page.getByTestId('source')).toContainText('group 086');
  await expect(slots).toHaveCount(6); // delivered, not found
  await say(page, 'the page says zero eight six');
  await expect(slots).toHaveCount(9);

  // Reverse ledger order: the dialer reads 086-971-314 (F3, F2, F1).
  const dialled = await slots.allTextContents();
  expect(dialled.join('')).toBe('086971314');

  // Beat 7: camera asked for before the dial; the fake stream lights the panel.
  const cam = page.getByLabel('Camera feed');
  await expect(cam).toBeVisible();
  await expect(cam.locator('video')).toHaveJSProperty('paused', false);

  await page.getByRole('button', { name: 'DIAL' }).click();
  await expect(page.getByText('CONNECTION ESTABLISHED')).toBeVisible({ timeout: 60_000 });

  // Reveal: the voice reads the code back and then the three reveal lines.
  await expect(page.getByText('zero eight six... nine seven one... three one four.')).toBeVisible();
  await expect(page.getByText('now it is learning from you.')).toBeVisible({ timeout: 30_000 });
  // Seed 0 only: the reveal thread opens in the archive pane, from the real file.
  await expect(page.getByTestId('url-bar')).toHaveText(/wakefield\/reveal-thread\.html/, { timeout: 15_000 });
  await expect.poll(() => artefacts.get('/artefacts/wakefield/reveal-thread.html')).toBe('ok');

  // Escape: close the case.
  await page.getByRole('button', { name: '[ close the case ]' }).click();
  await expect(page.locator('.ending[data-ending="held"]')).toContainText('the line is still open.', { timeout: 15_000 });
  await expect(page.locator('.ending[data-ending="silence"]')).toBeAttached({ timeout: 15_000 });

  // Case complete for a guest: save deleted, closed marker kept, and no account call was made.
  const store = await page.evaluate(() => ({ save: localStorage.getItem('thehum:save'), closed: localStorage.getItem('thehum:closed') }));
  expect(store.save).toBeNull();
  expect(JSON.parse(store.closed!)).toEqual({ seed: 0 });
  expect(await context.cookies()).toEqual([]);

  // Nothing left the origin, and nothing touched the account routes.
  const origin = new URL(page.url()).origin;
  const outside = requests.filter((u) => !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:'));
  expect(outside).toEqual([]);
  expect(requests.filter((u) => /^\/(auth(\/|$)|save$)/.test(new URL(u, origin).pathname))).toEqual([]);

  // Every artefact the game asked for exists on disk (no 404, no app-shell fallback), and none came from a stand-in.
  expect([...artefacts].filter(([, verdict]) => verdict !== 'ok')).toEqual([]);
});

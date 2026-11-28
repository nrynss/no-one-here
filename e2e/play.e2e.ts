// Task 11.10. Seed 0 (Case WAKEFIELD), a guest (no account), the real App on a scripted cast engine.
import { expect, test } from '@playwright/test';
import { recordRequests, say, serveArtefactFixtures } from './helpers.js';

test('seed 0: the correct solution path reaches the Escape ending as a guest', async ({ page, context }) => {
  const stubbed = await serveArtefactFixtures(page);
  const requests = recordRequests(page);

  await page.goto('/e2e/harness.html?seed=0');

  // Installer, then any key.
  await expect(page.getByText('Press any key to continue')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Space');

  // Beat 1 is scripted: cold-open email, "who is this?", the player's handle, "we've been waiting."
  await expect(page.getByText('who is this?')).toBeVisible({ timeout: 15_000 });
  await say(page, 'nobody');
  await expect(page.getByText("we've been waiting.")).toBeVisible();
  // Beat 2: the ally opens the line.
  await expect(page.getByText('are you there?')).toBeVisible();

  const slots = page.locator('[data-testid="slot"] .digit');
  await expect(slots).toHaveCount(0);

  // Reply to torch042: greeting -> F1 (fax, group 314).
  await say(page, 'hi torch042, i am here');
  await expect(page.getByText('group 314 is on the fax.')).toBeVisible();
  await expect(page.getByText(/FAX\[1\]/)).toBeVisible();
  await expect(slots).toHaveCount(3);

  // F2 (voicemail, group 971). The gate order in the case graph fires G2 before G3.
  await say(page, 'what about the site?');
  await expect(page.getByText('she left a voicemail.')).toBeVisible();
  await expect(slots).toHaveCount(6);

  // F3: the archive page. The group is in a comment, so the player views the source.
  await say(page, 'what about the site?');
  await expect(page.getByText('NEW FILE RECEIVED')).toBeVisible();
  await expect(page.getByTestId('url-bar')).toHaveText(/case-files\/f3\.html/);
  await page.getByRole('button', { name: '[SRC]' }).click();
  await expect(page.getByTestId('source')).toContainText('group 086');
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

  // Escape: close the case.
  await page.getByRole('button', { name: '[ close the case ]' }).click();
  await expect(page.locator('.ending[data-ending="held"]')).toContainText('the line is closed.', { timeout: 15_000 });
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

  console.log(stubbed.length ? `artefacts served from e2e/fixtures: ${[...new Set(stubbed)].join(', ')}` : 'artefacts: all real');
});

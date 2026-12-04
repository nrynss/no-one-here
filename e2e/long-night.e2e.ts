// Close the case, reload: the save is gone, the closed flag resumes as Long Night.
import { expect, test } from '@playwright/test';
import { recordRequests, startGame } from './helpers.js';
import { generate } from '../core/case/generator.js';
import { serialise } from '../core/save/index.js';
import { newSave } from '../shell/app/session.js';

test('close the case, reload: Long Night, no save, no installer', async ({ page }) => {
  const requests = recordRequests(page);
  // Start from a game that already reached the reveal (endingReached "unfinished"), as a guest would after dialling.
  const g = generate(0);
  const st = newSave(g);
  st.currentBeat = 9;
  st.unlockedFragments = ['F1', 'F2', 'F3'];
  st.endingReached = 'unfinished';
  await page.addInitScript((save) => {
    if (!sessionStorage.getItem('e2e-seeded')) {
      sessionStorage.setItem('e2e-seeded', '1');
      localStorage.setItem('thehum:save', save);
    }
  }, serialise(st));

  await page.goto('/e2e/harness.html');
  await startGame(page); // a saved case waits on the landing page until START
  await expect(page.getByRole('button', { name: '[ close the case ]' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: '[ close the case ]' }).click();
  await expect(page.locator('.ending[data-ending="silence"]')).toBeAttached({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: '[ BACK TO THE ARCHIVE ]' })).toBeVisible(); // a way back from the black
  expect(await page.evaluate(() => localStorage.getItem('thehum:save'))).toBeNull();

  await page.reload();
  await expect(page.getByText("you came back. it's the same night. i kept your place.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Press any key to continue')).toHaveCount(0);
  // Playtest: a calm settled screen, not a stuck download.
  await expect(page.locator('footer.status')).toContainText('archive open. case closed.');
  await expect(page.locator('footer.status')).not.toContainText(/restoring|%/);
  await expect(page.locator('[data-slot="dialer"]')).toContainText('CASE CLOSED');
  await expect(page.locator('[data-slot="dialer"]')).not.toContainText(/OFFLINE|restoring/);
  await expect(page.getByRole('button', { name: '[ close the case ]' })).toHaveCount(0);
  const store = await page.evaluate(() => ({ save: localStorage.getItem('thehum:save'), closed: localStorage.getItem('thehum:closed') }));
  expect(store.save).toBeNull(); // a Long Night session never writes the save back
  expect(JSON.parse(store.closed!)).toEqual({ seed: 0 });

  const origin = new URL(page.url()).origin;
  expect(requests.filter((u) => !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:'))).toEqual([]);
});

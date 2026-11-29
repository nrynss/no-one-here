// The landing page: first screen of a new case, before the installer. No outside requests.
import { expect, test } from '@playwright/test';
import { recordRequests, startGame } from './helpers.js';

test('landing shows first, says what the game is, and START reaches the installer', async ({ page }) => {
  const requests = recordRequests(page);
  await page.goto('/e2e/harness.html');

  const landing = page.getByRole('region', { name: 'About this game' });
  await expect(landing).toBeVisible();
  for (const h of ['WHAT IT IS', 'HOW TO PLAY', 'WHAT YOU NEED', 'HONEST LIMITS']) await expect(landing).toContainText(h);
  await expect(landing).toContainText('0.9 GB');
  await expect(landing).toContainText('WebGPU');
  await expect(landing.getByRole('link', { name: /README/ })).toHaveAttribute('href', /github\.com\/nrynss\/no-one-here/);
  await expect(page.getByLabel('Client installer')).toHaveCount(0); // not yet

  await startGame(page);
  await expect(landing).toHaveCount(0);
  await expect(page.getByLabel('Client installer')).toBeVisible();
  await expect(page.getByText('Press any key to continue')).toBeVisible({ timeout: 30_000 });

  const outside = requests.filter((u) => !u.startsWith('http://localhost:4173/') && !u.startsWith('data:') && !u.startsWith('blob:'));
  expect(outside).toEqual([]);
});

test('Enter also starts', async ({ page }) => {
  await page.goto('/e2e/harness.html');
  await expect(page.getByRole('region', { name: 'About this game' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Client installer')).toBeVisible();
});

test('focus cannot leave the landing page: covered menu and panels are inert', async ({ page }) => {
  await page.goto('/e2e/harness.html');
  await expect(page.getByRole('region', { name: 'About this game' })).toBeVisible();
  for (const key of ['Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Tab', 'Tab', 'Tab', 'Tab']) {
    await page.keyboard.press(key);
    expect(await page.evaluate(() => !!document.activeElement?.closest('.landing') || document.activeElement === document.body)).toBe(true);
  }
});

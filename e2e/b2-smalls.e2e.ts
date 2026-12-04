// Narrow window message, menu hover, hint wrap, dialer room: seen in a real browser.
import { expect, test } from '@playwright/test';
import { generate } from '../core/case/generator.js';
import { serialise } from '../core/save/index.js';
import { newSave } from '../shell/app/session.js';

async function seeded(page: import('@playwright/test').Page, start = true): Promise<void> {
  const st = newSave(generate(0));
  st.currentBeat = 2;
  await page.addInitScript((save) => localStorage.setItem('thehum:save', save), serialise(st));
  await page.goto('/e2e/harness.html');
  if (start) await page.getByRole('button', { name: '[ START ]' }).click(); // a saved case waits on the landing page until START
}

test('under the minimum width one plain message replaces the panels; wide enough it is gone', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 700 });
  await seeded(page, false); // the narrow message covers the landing page, so START cannot be pressed here
  await expect(page.locator('.narrow')).toBeVisible();
  await expect(page.locator('.narrow')).toContainText(/wider window/i);
  await page.setViewportSize({ width: 1100, height: 700 });
  await expect(page.locator('.narrow')).toBeHidden();
});

test('menu buttons change on hover, the hint strip wraps at 1024, the dialer keeps no camera room', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await seeded(page);
  const btn = page.getByRole('button', { name: '[EXPORT SAVE]' });
  const bg = () => btn.evaluate((e) => getComputedStyle(e).backgroundColor);
  const before = await bg();
  await btn.hover();
  expect(await bg()).not.toBe(before);
  await expect(page.getByTestId('hint')).toBeVisible({ timeout: 30_000 });
  const hint = await page.getByTestId('hint').evaluate((e) => getComputedStyle(e).textOverflow + '|' + getComputedStyle(e).whiteSpace);
  expect(hint).toBe('clip|normal');
  const pad = await page.locator('.dialer').evaluate((e) => parseFloat(getComputedStyle(e).paddingBottom));
  expect(pad).toBeLessThan(40);
});

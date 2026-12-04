// A tab closed before START leaves no save. A saved case still opens on the landing page and loads nothing until START.
import { expect, test, type Page } from '@playwright/test';
import { recordRequests, startGame } from './helpers.js';

const URL = '/e2e/harness.html';
const save = (page: Page) => page.evaluate(() => localStorage.getItem('thehum:save'));
const engines = (page: Page) => page.evaluate(() => window.__enginesMade);
// Anything past the page itself: model files, weights, audio packs, workers. Source files from vite are not assets.
const heavy = (urls: string[]) => urls.filter((u) => /\/(models|weights|audio-pack)\/|\.(onnx|gguf|bin|safetensors|wasm)(\?|$)/.test(u) || /worker/i.test(u));

test('close before START: no save; reopen shows the landing and loads nothing', async ({ page }) => {
  const requests = recordRequests(page);
  await page.goto(URL);
  await expect(page.getByRole('region', { name: 'About this game' })).toBeVisible();
  await page.evaluate(() => {
    window.dispatchEvent(new Event('beforeunload'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.reload(); // pagehide and unload run here too
  expect(await save(page)).toBeNull();
  await expect(page.getByRole('region', { name: 'About this game' })).toBeVisible();
  await expect(page.getByTestId('resume-line')).toHaveCount(0); // nothing was saved, so nothing to resume
  await page.waitForTimeout(1500);
  expect(await engines(page)).toBe(0);
  expect(heavy(requests)).toEqual([]);
});

test('START, then reload: landing with the resume line, no engines until START', async ({ page }) => {
  const requests = recordRequests(page);
  await page.goto(URL);
  await startGame(page);
  await expect(page.getByLabel('Client installer')).toBeVisible();
  await expect.poll(() => engines(page)).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event('beforeunload'))); // the tab is closed after START: this save is real
  expect(await save(page)).not.toBeNull();

  requests.length = 0;
  await page.reload();
  const landing = page.getByRole('region', { name: 'About this game' });
  await expect(landing).toBeVisible();
  await expect(page.getByTestId('resume-line')).toContainText('START resumes it');
  await expect(landing).toContainText('0.9 GB'); // the download line stays on the page
  await expect(page.getByText(/restoring case files/i)).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(await engines(page)).toBe(0);
  expect(heavy(requests)).toEqual([]);

  await startGame(page);
  await expect.poll(() => engines(page)).toBe(1);
  await expect(landing).toHaveCount(0);
});

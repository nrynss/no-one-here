import { expect, test, type Page } from '@playwright/test';

// Mean RMS (dBFS) over `ms` of 100 ms reads, in the browser.
const level = (page: Page, ms: number) =>
  page.evaluate(async (ms) => {
    const w = window as any;
    const reads: number[] = [];
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      reads.push(w.rms());
      await new Promise((r) => setTimeout(r, 100));
    }
    return { mean: reads.reduce((a, b) => a + b, 0) / reads.length, max: Math.max(...reads) };
  }, ms);

test('the line is silent between voice lines and still sounds during one', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/e2e/noise-probe.html');
  await page.waitForFunction(() => (window as any).ready, null, { timeout: 30_000 });
  await page.evaluate(() => (window as any).ctx.resume());

  await page.evaluate(() => (window as any).speak(1.5));
  const playing = await level(page, 1000);
  expect(playing.max).toBeGreaterThan(-35);

  // Line ends at 1.5 s, hiss tail 0.3 s; wait past both, then measure 1 s later.
  await page.waitForTimeout(1000);
  const idle = await level(page, 1200);
  expect(idle.max).toBeLessThan(-60);

  // The next line gets its own hiss and sounds again.
  await page.evaluate(() => (window as any).speak(1));
  const again = await level(page, 700);
  expect(again.max).toBeGreaterThan(-35);
  await page.waitForTimeout(2200);
  expect((await level(page, 800)).max).toBeLessThan(-60);
  await ctx.close();
});

test('the modem bed fades to silence about 10 s after the handshake and stays silent', async ({ browser }) => {
  test.setTimeout(60_000);
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/e2e/noise-probe.html');
  await page.waitForFunction(() => (window as any).ready, null, { timeout: 30_000 });
  await page.evaluate(() => (window as any).ctx.resume());
  await page.evaluate(() => (window as any).modem.play());
  await page.waitForTimeout(7500); // handshake over, hiss bed on
  expect((await level(page, 1000)).mean).toBeGreaterThan(-60);
  await page.waitForTimeout(4000); // past 10 s plus the 2 s fade
  expect((await level(page, 1500)).max).toBeLessThan(-60);
  await page.evaluate(() => (window as any).modem.stop());
  await ctx.close();
});

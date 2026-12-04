// The guided-path acceptance matrix (rows A-K of the plan). Seed 0, a guest, the real App on a scripted cast engine.
// Rows that need the opening use `begin` (installer and Beat 1); the others start from a seeded save, which skips both.
import { expect, test, type Page } from '@playwright/test';
import { begin, boot, box, delivered, found, say, slots, theirs } from './helpers.js';

const GROUPS = /\b(314|971|086)\b|three one four|nine seven one|zero eight six|oh eight six/i;
const rendered = (page: Page) => page.frameLocator('iframe[title="Archive page"]');
const hintBtn = (page: Page) => page.getByRole('button', { name: '[ NEED A HINT? ]' });
const strip = (page: Page) => page.getByTestId('hint');
const ack = (page: Page) => page.getByText("yes. that's the one, love.");
const digits = async (page: Page) => (await slots(page).allTextContents()).join('');

async function noGroupInContactLines(page: Page): Promise<void> {
  expect((await theirs(page).allTextContents()).filter((t) => GROUPS.test(t))).toEqual([]);
}

// ---- A -------------------------------------------------------------------------------------------------------------
test('A: a clean-save typed run fills each group only after its report, and no contact line holds a group', async ({ page, context }) => {
  expect(await context.cookies()).toEqual([]);
  await begin(page);
  await expect(slots(page)).toHaveCount(0); // delivered is not found
  await noGroupInContactLines(page);

  // The chip under the contact's line opens the fax in one click.
  await page.getByRole('button', { name: /Open fax/ }).click();
  await expect(page.getByRole('tab', { name: /FAX/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('fax-viewer').locator('img')).toBeVisible();
  await expect(slots(page)).toHaveCount(0); // opening is not reporting

  await say(page, 'it says three one four');
  await expect(slots(page)).toHaveCount(3);
  await expect(page.getByTestId('confirm')).toHaveText('Fax group confirmed');
  await expect(page.locator('.glabel')).toHaveText(['1 OF 3', '2 OF 3', '3 OF 3']); // position, not evidence
  await expect(page.getByText('she left a voicemail.')).toBeVisible();
  await expect(page.getByTestId('hint')).toContainText('transcript'); // the cue names the next lead (the voicemail)
  await page.getByRole('tab', { name: /INBOX/ }).click();
  await page.getByRole('list', { name: 'Messages' }).getByRole('button').filter({ hasText: /Voicemail/ }).first().click();
  await expect(page.getByTestId('email-body')).toContainText("she's still on the line"); // the transcript, so the clue needs no sound
  await expect(slots(page)).toHaveCount(3); // listening is not reporting
  await say(page, 'she says nine seven one');
  await expect(slots(page)).toHaveCount(6);
  await expect(page.getByTestId('confirm')).toHaveText('Voicemail group confirmed');

  await say(page, 'where is the case file kept?');
  await expect(slots(page)).toHaveCount(6); // asking where is not finding
  await page.getByRole('button', { name: /Open archive/ }).click();
  await expect(page.getByText('NEW FILE RECEIVED')).toBeVisible();
  await page.getByRole('button', { name: 'View source' }).click();
  await expect(page.getByTestId('source')).toContainText('group 086');
  await expect(slots(page)).toHaveCount(6);
  await noGroupInContactLines(page);
  await say(page, 'it says zero eight six');
  await expect(slots(page)).toHaveCount(9);
  await expect(page.getByTestId('confirm')).toHaveText('Archive group confirmed');
  expect(await digits(page)).toBe('086971314');

  await page.getByRole('button', { name: 'DIAL' }).click();
  await expect(page.getByText('CONNECTION ESTABLISHED')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: '[ close the case ]' }).click({ timeout: 60_000 });
  await expect(page.locator('.ending[data-ending="held"]')).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => localStorage.getItem('thehum:save'))).toBeNull();
});

// ---- B -------------------------------------------------------------------------------------------------------------
test('B: the ending shows the voice thread at once and its lines while the audio is held, then the page, then the close button', async ({ page }) => {
  await boot(page, found('F1', 'F2', 'F3'), 7);
  // No first sound ever starts and the audio is held: the text must still come.
  await page.evaluate(() => ((window.__tts.hold = true), (window.__tts.gate = true)));
  await page.getByRole('button', { name: 'DIAL' }).click();
  await expect(page.locator('.presence button.active')).toContainText('the-voice', { timeout: 60_000 });
  await expect(page.getByText('CONNECTION ESTABLISHED')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('now it is learning from you.')).toBeVisible({ timeout: 20_000 }); // not 4 lines x a 12 s wait
  expect(await page.evaluate(() => window.__tts.pending)).toBeGreaterThanOrEqual(0);
  await expect(page.getByTestId('url-bar')).toHaveText(/wakefield\/reveal-thread\.html/, { timeout: 15_000 });
  await expect(rendered(page).locator('body')).toBeVisible();
  await expect(page.getByRole('button', { name: '[ close the case ]' })).toBeVisible({ timeout: 15_000 });
  // Playtest: a line typed to the voice gets a plain system line, the To: line stays on the voice, and the hint says close or stay.
  await say(page, 'hello? is anyone there');
  await expect(page.locator('.notice')).toHaveText('the line is quiet. close the case, or stay.');
  await expect(page.locator('.presence button.active')).toContainText('the-voice');
  await page.getByRole('button', { name: /NEED A HINT/ }).click();
  await expect(page.getByTestId('hint-line')).toContainText('close the case, or stay');
  await expect(page.getByTestId('hint')).toHaveText('close the case, or stay. nothing else is left.');
  await expect(page.locator('.presence button.active')).toContainText('the-voice');
});

// ---- C -------------------------------------------------------------------------------------------------------------
const FORMS: Array<{ group: string; lead: string; before: number; forms: Array<[string, string, 'type' | 'speak']> }> = [
  { group: '314', lead: 'F1', before: 0, forms: [['314', 'digits', 'type'], ['it says three one four', 'words', 'type'], ['the fax, group 3 1 4', 'spaced', 'speak']] },
  { group: '971', lead: 'F2', before: 3, forms: [['971', 'digits', 'type'], ['nine seven one', 'words', 'speak'], ['she said nine... seven... one', 'pauses', 'speak']] },
  { group: '086', lead: 'F3', before: 6, forms: [['086', 'digits', 'type'], ['oh eight six', 'oh', 'speak'], ['zero eight six', 'zero', 'speak']] },
];
for (const g of FORMS) {
  for (const [line, name, how] of g.forms) {
    test(`C: group ${g.group} (${g.lead}) is read from "${name}" (${how}), acknowledged once, and repeating it changes nothing`, async ({ page }) => {
      const prior = FORMS.filter((f) => f.before < g.before).map((f) => f.lead);
      await boot(page, (st) => {
        delivered(g.lead)(st);
        found(...prior)(st);
        st.unlockedFragments = [...new Set(st.unlockedFragments)];
      });
      await expect(slots(page)).toHaveCount(g.before);
      const report = async (): Promise<void> => {
        if (how === 'type') await say(page, line);
        else {
          await expect(box(page)).toHaveAttribute('aria-busy', 'false', { timeout: 40_000 });
          await page.evaluate((t) => window.__stt.emit(t), line);
        }
      };
      await report();
      await expect(slots(page)).toHaveCount(g.before + 3);
      await expect(ack(page)).toHaveCount(1);
      await expect(box(page)).toHaveAttribute('aria-busy', 'false', { timeout: 40_000 });
      await report(); // the same words again
      await page.waitForTimeout(800);
      await expect(slots(page)).toHaveCount(g.before + 3);
      await expect(ack(page)).toHaveCount(1);
    });
  }
}

// ---- D -------------------------------------------------------------------------------------------------------------
test('D: asking where the fax is leaves its group empty; a later report fills it', async ({ page }) => {
  await boot(page, delivered('F1'));
  await say(page, 'where is the fax?');
  await page.waitForTimeout(500);
  await expect(slots(page)).toHaveCount(0);
  await say(page, 'where is the case file kept?');
  await page.waitForTimeout(500);
  await expect(slots(page)).toHaveCount(0);
  await say(page, 'it says three one four');
  await expect(slots(page)).toHaveCount(3);
});

test('D: asking where the case file is kept offers the archive and leaves its group empty', async ({ page }) => {
  await boot(page, found('F1', 'F2'));
  await expect(slots(page)).toHaveCount(6);
  await say(page, 'where is the case file kept?');
  await expect(page.getByRole('button', { name: /Open archive/ })).toBeVisible();
  await expect(slots(page)).toHaveCount(6);
  await say(page, 'it says zero eight six');
  await expect(slots(page)).toHaveCount(9);
});

// ---- E -------------------------------------------------------------------------------------------------------------
test('E: a voice that never ends leaves the text shown, the box open at once, and a report accepted', async ({ page }) => {
  await page.clock.install();
  await begin(page);
  await page.evaluate(() => (window.__tts.hold = true));
  await say(page, 'it says three one four');
  await expect(page.getByText('she left a voicemail.')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__tts.pending)).toBeGreaterThan(0); // the voice is "playing" and stays so
  await expect(box(page)).toHaveAttribute('aria-busy', 'false', { timeout: 1000 });
  await say(page, 'she says nine seven one');
  await expect(async () => {
    await page.clock.fastForward(21_000);
    await expect(slots(page)).toHaveCount(6, { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
});

test('E: a voice that fails still shows the text, opens the box, and accepts a report', async ({ page }) => {
  await begin(page);
  await page.evaluate(() => (window.__tts.fail = true));
  await say(page, 'it says three one four');
  await expect(page.getByText('she left a voicemail.')).toBeVisible({ timeout: 5000 }); // at once, not after the 12 s cap
  await expect(box(page)).toHaveAttribute('aria-busy', 'false', { timeout: 5000 });
  await say(page, 'she says nine seven one');
  await expect(slots(page)).toHaveCount(6, { timeout: 15_000 });
});

test('E: a voice that never starts still shows the text after its cap, and the box opens', async ({ page }) => {
  await page.clock.install();
  await begin(page);
  await page.evaluate(() => (window.__tts.stall = true));
  await say(page, 'it says three one four');
  await expect(async () => {
    await page.clock.fastForward(5_000);
    await expect(page.getByText('she left a voicemail.')).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await expect(async () => {
    await page.clock.fastForward(5_000);
    await expect(box(page)).toHaveAttribute('aria-busy', 'false', { timeout: 1000 });
  }).toPass({ timeout: 30_000 }); // the voice never returns: the box opens anyway
  await expect(slots(page)).toHaveCount(3); // the ack is not lost to the stall
});

// ---- F -------------------------------------------------------------------------------------------------------------
test('F: a saved game with two groups found resumes with 6 digits, the archive lead, torch042 offline and spectre answering', async ({ page }) => {
  await boot(page, (st) => {
    found('F1', 'F2')(st);
    delivered('F3')(st);
    st.contactStates.ally = { online: false, lastSeen: '2002-03-14T21:02:00.000Z', disappeared: true };
  });
  await expect(slots(page)).toHaveCount(6);
  expect(await digits(page)).toMatch(/^\d{6}$/);
  await expect(page.getByTestId('confirm')).toHaveText(''); // a restored group has no fresh report: no confirmation
  await expect(strip(page)).toContainText('case files'); // the archive lead's cue
  await expect(page.getByRole('list', { name: 'Contacts' }).getByRole('listitem').filter({ hasText: 'torch042' })).toContainText('last seen');
  await page.getByRole('button', { name: 'spectre' }).click();
  await expect(page.getByTestId('to-line')).toContainText('spectre');
  await say(page, 'is it in the page source?');
  await expect.poll(() => theirs(page).count()).toBeGreaterThan(0); // spectre answers, in the spectre thread
  expect(await page.getByRole('log').textContent()).toContain('spectre (');
  await expect(page.locator('.presence button.active')).toContainText('spectre');
});

test('F: an old save (delivered fragments, no found markers) still shows its digits', async ({ page }) => {
  await boot(page, (st) => {
    st.unlockedFragments.push('F1', 'F2'); // no beat:guided, no found:* keys
    st.shownFacts.push('greeting');
  });
  await expect(slots(page)).toHaveCount(6);
});

// ---- G -------------------------------------------------------------------------------------------------------------
test('G: a plausible but incomplete guess fills nothing; the hint rungs name the place, then narrow, with no digit', async ({ page }) => {
  await boot(page, delivered('F1'));
  await say(page, "it's a ledger");
  await expect(page.getByText(/close, love\. look at the fax again\./)).toBeVisible();
  await expect(slots(page)).toHaveCount(0);
  await hintBtn(page).click();
  await expect(page.getByTestId('hint-line')).toContainText('FAX tab');
  await hintBtn(page).click();
  await expect(page.getByTestId('hint-line')).toContainText('one group is printed on it');
  const line = (await page.getByTestId('hint-line').textContent()) ?? '';
  expect(line.replaceAll('torch042', '')).not.toMatch(/\d/); // the handle holds digits
  await expect(slots(page)).toHaveCount(0);
});

// ---- H -------------------------------------------------------------------------------------------------------------
test('H: opening the fax by its tab, not the chip, clears the cue', async ({ page }) => {
  await boot(page, delivered('F1'));
  await expect(strip(page)).toContainText('a fax came through');
  await page.getByRole('tab', { name: /FAX/ }).click();
  await expect(strip(page)).toContainText('a fax came through'); // the tab alone is not the item
  await page.getByRole('list', { name: 'Faxes' }).getByRole('button').first().click();
  await expect(strip(page)).not.toContainText('a fax came through');
  await expect(strip(page)).toContainText('read the fax');
});

// ---- I -------------------------------------------------------------------------------------------------------------
test('I: leaving the archive on [SRC] then dialling shows the rendered reveal thread', async ({ page }) => {
  await boot(page, found('F1', 'F2', 'F3'), 7);
  await page.getByRole('button', { name: 'View source' }).click();
  await expect(page.getByTestId('source')).toBeVisible();
  await page.getByRole('button', { name: 'DIAL' }).click();
  await expect(page.getByTestId('url-bar')).toHaveText(/wakefield\/reveal-thread\.html/, { timeout: 60_000 });
  await expect(page.getByTestId('source')).toHaveCount(0);
  await expect(page.locator('iframe[title="Archive page"]')).toBeVisible();
});

// ---- J -------------------------------------------------------------------------------------------------------------
test('J: junk alone reaches every delivery and all nine digits within 25 turns, and DIAL opens', async ({ page }) => {
  await begin(page);
  let turns = 0;
  while ((await slots(page).count()) < 9 && turns < 25) {
    await say(page, 'zzz');
    turns++;
  }
  await expect(slots(page)).toHaveCount(9, { timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'DIAL' })).toBeEnabled();
  await page.getByRole('tab', { name: /FAX/ }).click();
  await expect(page.getByRole('list', { name: 'Faxes' }).getByRole('button')).toHaveCount(1);
  await page.getByRole('tab', { name: /INBOX/ }).click();
  await expect(page.getByRole('list', { name: 'Messages' })).toContainText('Voicemail');
  await expect(page.getByRole('list', { name: 'Messages' })).toContainText('the site went up');
});

// ---- K -------------------------------------------------------------------------------------------------------------
for (const first of ['hello', 'who are you?']) {
  test(`K: the first line "${first}" starts the exchange, to the opener, and is not eaten`, async ({ page }) => {
    await page.goto('/e2e/harness.html');
    await page.getByRole('button', { name: '[ START ]' }).click();
    await expect(page.getByText('Press any key to continue')).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('Space');
    await expect(page.getByText('who is this?')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByLabel('Reply to torch042')).toBeVisible();
    await say(page, first);
    await expect(page.locator('.msg.player')).toHaveCount(1);
    await expect(page.locator('.msg.player .text')).toHaveText(first);
    if (first === 'who are you?') await expect(page.getByText('torch042, love. i kept the logs. someone had to.')).toBeVisible();
    else await expect(page.getByText('the fax is in your inbox.')).toBeVisible();
    await expect(page.getByText('have a look at the fax. go on.')).toBeVisible();
    await expect(page.getByText('tell me what it says, love.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Open fax/ })).toBeVisible();
  });
}

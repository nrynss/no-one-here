import { describe, expect, it } from 'vitest';
import { GameCore, GUIDED_MARK } from '../../core/contracts/index.js';
import { generate } from '../../core/case/generator.js';
import { cueOf } from './script.js';
import { newSave } from './session.js';
import { CLOSE_HINT, closeHint, closeLabel, DIAL_HINT, hintFor, NO_LEAD_HINT, quietLine, type HintState } from './hint.js';

const base: HintState = {
  ready: true,
  beat1Done: true,
  locked: false,
  speaker: '',
  opener: 'torch042',
  mic: 'off',
  cue: '',
  leadKind: null,
  to: 'torch042',
  groupsFilled: 0,
  groupsTotal: 3,
  closeReady: false,
  closeLabel: 'close the case',
  yourTurn: false,
};
const h = (o: Partial<HintState>) => hintFor({ ...base, ...o });

describe('hintFor: state to one plain line', () => {
  it.each<[string, Partial<HintState>, string]>([
    ['installer or reading background', { ready: false, locked: true }, ''],
    ['Beat 1 waiting, mic off', { beat1Done: false }, 'reply to torch042: say hi, or ask who it is. [ MIC ] to speak.'],
    ['Beat 1 waiting, mic on', { beat1Done: false, mic: 'listening' }, 'reply to torch042: say hi, or ask who it is. you can speak.'],
    ['Beat 1 waiting, mic blocked', { beat1Done: false, mic: 'denied' }, 'reply to torch042: say hi, or ask who it is'],
    ['a contact is talking', { locked: true, speaker: 'spectre' }, 'spectre is talking. wait.'],
    ['talking beats a cue', { locked: true, speaker: 'spectre', cue: 'new mail — open INBOX' }, 'spectre is talking. wait.'],
    ['a cue', { cue: 'a fax came through. open it.' }, 'a fax came through. open it.'],
    ['Beat 1 waiting, mic loading', { beat1Done: false, mic: 'starting' }, 'reply to torch042: say hi, or ask who it is. mic is loading.'],
    ['fax open, not yet reported', { leadKind: 'fax' }, 'read the fax. tell torch042 the group on it.'],
    ['voicemail open', { leadKind: 'voicemail', to: 'spectre' }, 'listen, or read the transcript. tell spectre the group.'],
    ['mail open', { leadKind: 'mail' }, 'read the message. tell torch042 the group in it.'],
    ['archive page open', { leadKind: 'archive' }, 'read the page. tell torch042 the group you find.'],
    ['quiet for a while, mic on', { yourTurn: true, mic: 'idle' }, 'your turn. type, or speak.'],
    ['quiet for a while, mic off', { yourTurn: true }, 'your turn. type.'],
    ['quiet for a while, mic blocked', { yourTurn: true, mic: 'denied' }, 'your turn. type.'],
    ['two groups in, nothing open', { groupsFilled: 2 }, ''],
    ['all groups found', { groupsFilled: 3, yourTurn: true }, DIAL_HINT],
    ['the close button shows', { groupsFilled: 3, closeReady: true, locked: true, speaker: 'the-voice' }, CLOSE_HINT],
    ['three of four groups in', { groupsFilled: 3, groupsTotal: 4 }, ''],
    ['all four groups in', { groupsFilled: 4, groupsTotal: 4 }, DIAL_HINT],
    ['the desk close button shows', { groupsFilled: 4, groupsTotal: 4, closeReady: true, closeLabel: 'CLOSE THE DESK' }, 'CLOSE THE DESK, or stay. nothing else is left.'],
    ['mic blocked, nothing else', { mic: 'denied' }, 'mic blocked. type instead.'],
    ['nothing to say', {}, ''],
  ])('%s', (_name, over, want) => {
    expect(h(over)).toBe(want);
  });

  it('never says "keep asking" and never holds a digit', () => {
    const lines = [NO_LEAD_HINT, DIAL_HINT, CLOSE_HINT];
    for (const kind of ['fax', 'voicemail', 'mail', 'archive'] as const) lines.push(h({ leadKind: kind, to: 'spectre' }));
    for (const g of [0, 1, 2, 3]) lines.push(h({ groupsFilled: g, yourTurn: true }));
    for (const l of lines) {
      expect(l).not.toMatch(/keep asking/i);
      expect(l).not.toMatch(/\d/);
    }
  });

  it('the quiet line and the close hint name the right button for each case, with no digit', () => {
    expect(quietLine(closeLabel(false))).toBe('the line is quiet. close the case, or stay.');
    expect(quietLine(closeLabel(true))).toBe('the line is quiet. CLOSE THE DESK, or stay.');
    expect(closeHint(closeLabel(true))).toBe(h({ closeReady: true, closeLabel: closeLabel(true) }));
    expect(quietLine(null)).toBe('the line is quiet. the case is closed.');
    for (const l of [quietLine(null), quietLine('close the case'), quietLine('CLOSE THE DESK')]) expect(l).not.toMatch(/\d/);
  });

  it('every line is lowercase client text, short, with no contact voice', () => {
    for (const o of [{ locked: true, speaker: 'm0xie' }, { cue: 'new mail — open INBOX' }, { yourTurn: true }, { leadKind: 'fax' as const }, { mic: 'denied' as const }]) {
      const line = h(o);
      expect(line.length).toBeLessThanOrEqual(60);
      expect(line).not.toMatch(/[!?]/);
    }
  });
});

describe('the hint ladder and cues for every lead', () => {
  // Seeds 0 (authored) and a few random ones. F1 is delivered, then its two hints are read.
  for (const seed of [0, 1, 7, 42]) {
    it(`seed ${seed}: each lead's cue and two hints name a place, hold no digit, and never say "keep asking"`, () => {
      const g = generate(seed);
      for (const f of g.fragments) {
        const core = new GameCore(g, { ...newSave(g), shownFacts: [GUIDED_MARK], unlockedFragments: g.fragments.slice(0, g.fragments.indexOf(f) + 1).map((x) => x.id) });
        // Earlier fragments count as found, so this fragment is the open lead.
        for (const e of g.fragments.slice(0, g.fragments.indexOf(f))) core.state.shownFacts.push(`found:${e.id}`);
        expect(core.currentLead()?.id).toBe(f.id);
        const r1 = core.hint()!;
        const r2 = core.hint()!;
        expect([r1.rung, r2.rung]).toEqual([1, 2]);
        expect(r1.text).toMatch(/INBOX|FAX|ARCHIVE|case files|site/i); // rung 1 names the place
        for (const t of [cueOf(g, f).text, r1.text, r2.text]) {
          expect(t.replaceAll(g.contacts[0]!.handle, 'the ally')).not.toMatch(/\d/); // the handle holds digits
          expect(t).not.toMatch(/MAIL tab|tell them/);
          expect(t).not.toMatch(/keep asking/i);
        }
      }
    });
  }
});

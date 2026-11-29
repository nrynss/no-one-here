import { describe, expect, it } from 'vitest';
import { hintFor, type HintState } from './hint.js';

const base: HintState = {
  ready: true,
  beat1Done: true,
  locked: false,
  speaker: '',
  opener: 'torch042',
  mic: 'off',
  mailWaiting: false,
  faxWaiting: false,
  groupsFilled: 0,
  yourTurn: false,
};
const h = (o: Partial<HintState>) => hintFor({ ...base, ...o });

describe('hintFor: state to one plain line', () => {
  it.each<[string, Partial<HintState>, string]>([
    ['installer or reading background', { ready: false, locked: true }, ''],
    ['Beat 1 waiting, mic off', { beat1Done: false }, 'reply to torch042: type your name, or press [ MIC ]'],
    ['Beat 1 waiting, mic on', { beat1Done: false, mic: 'listening' }, 'reply to torch042: type your name, or speak'],
    ['Beat 1 waiting, mic blocked', { beat1Done: false, mic: 'denied' }, 'reply to torch042: type your name'],
    ['a contact is talking', { locked: true, speaker: 'spectre' }, 'spectre is talking. wait.'],
    ['talking beats mail', { locked: true, speaker: 'spectre', mailWaiting: true }, 'spectre is talking. wait.'],
    ['mail waiting', { mailWaiting: true }, 'new mail — open INBOX'],
    ['fax waiting', { faxWaiting: true }, 'new fax — open the FAX tab'],
    ['Beat 1 waiting, mic loading', { beat1Done: false, mic: 'starting' }, 'reply to torch042: type your name. mic is loading.'],
    ['quiet for a while, mic on', { yourTurn: true, mic: 'idle' }, 'your turn. type, or speak.'],
    ['quiet for a while, mic off', { yourTurn: true }, 'your turn. type.'],
    ['quiet for a while, mic loading', { yourTurn: true, mic: 'starting' }, 'your turn. type.'],
    ['quiet for a while, mic blocked', { yourTurn: true, mic: 'denied' }, 'your turn. type.'],
    ['one group in', { groupsFilled: 1 }, 'dialer: 1 of 3 groups. keep asking.'],
    ['two groups in', { groupsFilled: 2 }, 'dialer: 2 of 3 groups. keep asking.'],
    ['all groups in', { groupsFilled: 3, yourTurn: true }, 'all digits in. press DIAL.'],
    ['mic blocked, nothing else', { mic: 'denied' }, 'mic blocked. type instead.'],
    ['nothing to say', {}, ''],
  ])('%s', (_name, over, want) => {
    expect(h(over)).toBe(want);
  });

  it('every line is lowercase client text, short, with no contact voice', () => {
    for (const o of [{ locked: true, speaker: 'm0xie' }, { mailWaiting: true }, { yourTurn: true }, { groupsFilled: 2 }, { mic: 'denied' as const }]) {
      const line = h(o);
      expect(line.length).toBeLessThanOrEqual(60);
      expect(line).not.toMatch(/[!?]/);
    }
  });
});

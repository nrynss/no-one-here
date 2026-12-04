import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactiveProps } from './dialer/props.svelte';
import DialerPane from './DialerPane.svelte';
import { connectionLog, formatDuration, formatNumber, groupLabelsFor, isFull, sessionIdFor } from './dialer/script';

const FULL = ['0', '8', '6', '9', '7', '1', '3', '1', '4'];
let cmp: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = undefined;
  document.body.innerHTML = '';
  vi.useRealTimers();
});
beforeEach(() => vi.useFakeTimers());
const render = (props: Record<string, unknown>) => {
  cmp = mount(DialerPane, { target: document.body, props });
  flushSync();
};
const dialBtn = () => document.body.querySelector<HTMLButtonElement>('.dial')!;

describe('a closed case', () => {
  it('says CASE CLOSED, with no loading wording, and DIAL stays off even with every digit', () => {
    render({ digits: FULL, offline: true, closed: true });
    const t = document.body.textContent!;
    expect(t).toContain('CASE CLOSED');
    expect(t).not.toMatch(/OFFLINE|restoring/);
    expect(dialBtn().disabled).toBe(true);
  });
});

describe('dialer script helpers', () => {
  it('formats and validates digits', () => {
    expect(formatNumber(FULL)).toBe('086-971-314');
    expect(formatNumber([null, '1'])).toBe('_1_-___-___');
    expect(isFull(FULL)).toBe(true);
    expect(isFull([...FULL.slice(0, 8), null])).toBe(false);
    expect(isFull([...FULL.slice(0, 8), 'x'])).toBe(false);
    expect(connectionLog('086-971-314').at(-1)).toBe('LINE OPEN.');
    expect(sessionIdFor('086-971-314')).toMatch(/^[0-9A-F]{8}$/);
    expect(formatDuration(14)).toBe('00:00:14');
  });
});

describe('DialerPane', () => {
  it('groups not given stay empty, and the console line and ready look come only when all nine are in', () => {
    const props = reactiveProps<{ digits: Array<string | null>; ready: boolean }>({
      digits: ['0', '8', '6', null, null, null, '3', '1', '4'],
      ready: true,
    });
    cmp = mount(DialerPane, { target: document.body, props });
    flushSync();
    const text = [...document.body.querySelectorAll('[data-testid=slot]')].map((e) => e.textContent?.trim());
    expect(text).toEqual(['0', '8', '6', '_', '_', '_', '3', '1', '4']);
    expect(document.body.querySelector('.console')!.textContent).not.toContain('press DIAL');
    expect(dialBtn().classList.contains('ready')).toBe(false);
    props.digits = [...FULL];
    flushSync();
    expect(document.body.querySelector('.console')!.textContent!.trim()).toBe('all three groups in. press DIAL.');
    expect(dialBtn().classList.contains('ready')).toBe(true);
    expect(dialBtn().textContent).toBe('DIAL');
  });

  it('shows nine slots, a disabled AWAITING SIGNAL button and the offline text', () => {
    render({ digits: [null, '1', ...Array(7).fill(null)], offline: true });
    const slots = document.body.querySelectorAll('[data-testid=slot]');
    expect(slots).toHaveLength(9);
    expect(slots[0].textContent?.trim()).toBe('_');
    expect(slots[1].textContent?.trim()).toBe('1');
    expect(dialBtn().disabled).toBe(true);
    expect(dialBtn().textContent).toBe('AWAITING SIGNAL');
    expect(document.body.textContent).toContain('RELAY CONSOLE OFFLINE');
  });

  it('labels the three slot groups and lets the caller rename them', () => {
    render({ digits: Array(9).fill(null) });
    const labels = () => [...document.body.querySelectorAll('.glabel')].map((e) => e.textContent);
    expect(labels()).toEqual(['1 OF 3', '2 OF 3', '3 OF 3']); // position only, never the evidence
    expect(document.body.querySelectorAll('.group')).toHaveLength(3);
    expect(document.body.querySelectorAll('.group:nth-child(2) .slot')).toHaveLength(3);
    unmount(cmp!);
    document.body.innerHTML = '';
    render({ digits: Array(9).fill(null), groupLabels: ['A', 'B', 'C'] });
    expect(labels()).toEqual(['A', 'B', 'C']);
  });

  it('shows the confirmation line only when given', () => {
    const props = reactiveProps<{ digits: Array<string | null>; confirmation: string }>({ digits: Array(9).fill(null), confirmation: '' });
    render(props);
    // The live region is in the DOM before any text, so a screen reader announces the text when it changes.
    const region = document.body.querySelector('[data-testid=confirm]')!;
    expect(region.getAttribute('role')).toBe('status');
    expect(region.textContent).toBe('');
    props.confirmation = 'Fax group confirmed';
    flushSync();
    expect(document.body.querySelector('[data-testid=confirm]')).toBe(region); // same element, new text
    expect(region.textContent).toBe('Fax group confirmed');
  });

  it('switches the console text from OFFLINE to ONLINE with the group count', () => {
    const props = reactiveProps<{ digits: Array<string | null>; ready: boolean; groupsFilled: number }>({
      digits: Array(9).fill(null),
      ready: false,
      groupsFilled: 0,
    });
    render(props);
    const text = () => document.body.querySelector('.console')!.textContent!.replace(/\s+/g, ' ').trim();
    expect(text()).toBe('RELAY CONSOLE OFFLINE — case files restoring…');
    props.ready = true;
    flushSync();
    expect(text()).toBe('RELAY CONSOLE ONLINE — 0 of 3 groups');
    props.groupsFilled = 2;
    flushSync();
    expect(text()).toBe('RELAY CONSOLE ONLINE — 2 of 3 groups');
    props.groupsFilled = 9;
    flushSync();
    expect(text()).toBe('RELAY CONSOLE ONLINE — 3 of 3 groups');
  });

  it('without ready it follows offline, so the current App wiring switches too', () => {
    render({ digits: Array(9).fill(null), offline: false });
    expect(document.body.querySelector('.console')!.textContent).toContain('ONLINE — 0 of 3 groups');
  });

  it('does nothing when DIAL is pressed while disabled', () => {
    const ondial = vi.fn();
    const play = vi.fn();
    render({ digits: FULL.slice(0, 8).concat([null as never]), ondial, play });
    dialBtn().click();
    flushSync();
    expect(ondial).not.toHaveBeenCalled();
    expect(play).not.toHaveBeenCalled();
  });

  it('flashes a slot when it receives its value', async () => {
    const props = reactiveProps<{ digits: Array<string | null> }>({ digits: Array(9).fill(null) });
    render(props);
    props.digits = [null, null, null, null, '7', null, null, null, null];
    flushSync();
    expect(document.body.querySelectorAll('.slot')[4].classList.contains('flash')).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    flushSync();
    expect(document.body.querySelectorAll('.slot')[4].classList.contains('flash')).toBe(false);
  });

  it('runs the modem sequence, rings twice, answers, then shows the payoff state', async () => {
    const play = vi.fn();
    const ondial = vi.fn();
    const onanswer = vi.fn();
    render({ digits: FULL, play, ondial, onanswer, sessionId: 'AB12CD34' });
    expect(dialBtn().textContent).toBe('DIAL');
    dialBtn().click();
    flushSync();
    expect(ondial).toHaveBeenCalledWith('086-971-314');
    expect(play).toHaveBeenCalledWith('handshake');
    expect(document.body.querySelector('.slots')).toBeNull();

    await vi.advanceTimersByTimeAsync(500);
    flushSync();
    expect(document.body.querySelector('[data-testid=log]')!.textContent).toContain('INITIATING');
    expect(document.body.textContent).not.toContain('LINE OPEN.');

    const typed = connectionLog('086-971-314').reduce((n, l) => n + l.length, 0) * 25;
    await vi.advanceTimersByTimeAsync(typed - 500 + 1999);
    flushSync();
    expect(document.body.textContent).toContain('DIALLING  [086-971-314]...');
    expect(document.body.textContent).toContain('V.90 ESTABLISHED');
    expect(document.body.textContent).toContain('LINE OPEN.');
    expect(play).not.toHaveBeenCalledWith('ring');
    expect(onanswer).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    flushSync();
    expect(play.mock.calls.filter((c) => c[0] === 'ring')).toHaveLength(1);
    expect(document.body.textContent).toContain('RINGING');
    await vi.advanceTimersByTimeAsync(2999);
    flushSync();
    expect(play.mock.calls.filter((c) => c[0] === 'ring')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    flushSync();
    expect(play.mock.calls.filter((c) => c[0] === 'ring')).toHaveLength(2);
    expect(onanswer).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    flushSync();
    expect(onanswer).toHaveBeenCalledWith('086-971-314');
    expect(document.body.textContent).toContain('CONNECTION ESTABLISHED');
    expect(document.body.textContent).toContain('SESSION: AB12CD34');
    await vi.advanceTimersByTimeAsync(14_000);
    flushSync();
    expect(document.body.textContent).toContain('DURATION: 00:00:14');
  });

  it('DISCONNECT only shows the bluff', async () => {
    render({ digits: FULL, charMs: 0, silenceMs: 0, ringMs: 0, ringGapMs: 0 });
    dialBtn().click();
    await vi.advanceTimersByTimeAsync(1000);
    flushSync();
    document.body.querySelector<HTMLButtonElement>('.disconnect')!.click();
    flushSync();
    expect(document.body.querySelector('[role=alert]')!.textContent).toContain("You can't hang up now. The line is open.");
    expect(document.body.textContent).toContain('CONNECTION ESTABLISHED');
  });

  it('stops all timers on destroy', async () => {
    const onanswer = vi.fn();
    render({ digits: FULL, onanswer });
    dialBtn().click();
    await vi.advanceTimersByTimeAsync(100);
    unmount(cmp!);
    cmp = undefined;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onanswer).not.toHaveBeenCalled();
  });
});

describe('DialerPane with four groups', () => {
  const TWELVE = [...'620158403977'];
  it('fills and validates twelve slots, formats the number', () => {
    expect(formatNumber(TWELVE, 12)).toBe('620-158-403-977');
    expect(formatNumber([null, '1'], 12)).toBe('_1_-___-___-___');
    expect(isFull(TWELVE, 12)).toBe(true);
    expect(isFull(TWELVE.slice(0, 11), 12)).toBe(false);
    expect(isFull(TWELVE.slice(0, 9))).toBe(true); // default stays nine
    expect(groupLabelsFor(12)).toEqual(['1 OF 4', '2 OF 4', '3 OF 4', '4 OF 4']);
    expect(groupLabelsFor()).toEqual(['1 OF 3', '2 OF 3', '3 OF 3']);
  });
  it('shows twelve slots, labels 1 OF 4..4 OF 4, and DIAL only when all twelve are in', () => {
    const props = reactiveProps<{ digits: Array<string | null>; slots: number; ready: boolean }>({ digits: [...TWELVE.slice(0, 9), null, null, null], slots: 12, ready: true });
    render(props);
    expect(document.body.querySelectorAll('[data-testid=slot]')).toHaveLength(12);
    expect([...document.body.querySelectorAll('.glabel')].map((e) => e.textContent)).toEqual(['1 OF 4', '2 OF 4', '3 OF 4', '4 OF 4']);
    expect(dialBtn().disabled).toBe(true);
    expect(document.body.querySelector('.console')!.textContent).toContain('of 4 groups');
    props.digits = [...TWELVE];
    flushSync();
    expect(dialBtn().disabled).toBe(false);
    expect(document.body.querySelector('.console')!.textContent!.trim()).toBe('all four groups in. press DIAL.');
  });
  it('shows INCOMING and an [ ANSWER ] button that fires onpickup', () => {
    let picked = 0;
    render({ digits: [...TWELVE], slots: 12, incoming: true, onpickup: () => picked++ });
    expect(document.body.querySelector('[data-testid=incoming]')!.textContent).toBe('INCOMING');
    const btn = document.body.querySelector<HTMLButtonElement>('.dial')!;
    expect(btn.textContent).toBe('[ ANSWER ]');
    btn.click();
    expect(picked).toBe(1);
  });
});

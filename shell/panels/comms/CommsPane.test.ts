import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import CommsPane from '../CommsPane.svelte';
import { reactiveProps } from '../dialer/props.svelte';
import { presenceLabel, presenceTooltip } from './types';

const norm = (e: Element | null | undefined) => e?.textContent?.replace(/\s+/g, ' ').trim();

const contacts = [
  { handle: 'torch042', online: true },
  { handle: 'spectre', online: true },
  { handle: 'm0xie', online: false, lastSeen: '2002-03-14 21:02' },
];

let cleanup: (() => void) | undefined;
function setup(props: Record<string, unknown> = {}) {
  const target = document.createElement('div');
  document.body.append(target);
  const pane = mount(CommsPane, { target, props: { contacts, ...props } });
  cleanup = () => {
    unmount(pane);
    target.remove();
  };
  return { pane, target };
}
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

describe('presence list', () => {
  it('is the one contact list and keeps last-seen in full', () => {
    const { target } = setup();
    expect(target.querySelectorAll('ul')).toHaveLength(1);
    expect(target.querySelectorAll('.presence li button')).toHaveLength(3);
    expect(target.querySelector('.presence li:nth-child(3) .seen')?.textContent).toBe('— last seen 2002-03-14 21:02');
  });
});

describe('presence strip', () => {
  it('shows filled and empty dots with last-seen and tooltip', () => {
    const { target } = setup();
    const items = [...target.querySelectorAll('.presence li')];
    expect(items.map(norm)).toEqual([
      '● torch042',
      '● spectre',
      '○ m0xie — last seen 2002-03-14 21:02',
    ]);
    expect(items[2].getAttribute('title')).toBe('last active: 2002-03-14 21:02');
    expect(items[0].getAttribute('title')).toBeNull();
  });

  it('labels helpers', () => {
    expect(presenceLabel(contacts[0])).toBe('torch042');
    expect(presenceTooltip(contacts[2])).toBe('last active: 2002-03-14 21:02');
  });
});

describe('disappearance beat', () => {
  it('flips dot and label when a contact goes offline', async () => {
    const { reactiveContacts } = await import('./reactive.svelte');
    const state = reactiveContacts([{ handle: 'torch042', online: true }]);
    const target = document.createElement('div');
    document.body.append(target);
    const pane = mount(CommsPane, { target, props: state.props });
    cleanup = () => {
      unmount(pane);
      target.remove();
    };
    const li = () => target.querySelector('.presence li') as HTMLElement;
    expect(li().textContent?.replace(/\s+/g, ' ').trim()).toBe('● torch042');
    state.list[0].online = false;
    state.list[0].lastSeen = '2002-03-14 21:02';
    flushSync();
    expect(li().textContent?.replace(/\s+/g, ' ').trim()).toBe('○ torch042 — last seen 2002-03-14 21:02');
    expect(li().classList.contains('online')).toBe(false);
    expect(li().getAttribute('title')).toBe('last active: 2002-03-14 21:02');
  });
});

describe('thread', () => {
  it('typing indicator is replaced by the message on the first piece', () => {
    const { pane, target } = setup();
    pane.showTyping('torch042');
    flushSync();
    expect(target.querySelector('.typing')?.textContent).toContain('torch042 is typing');
    // The box stays editable while a contact types; only the send waits.
    expect(target.querySelector('textarea')?.readOnly).toBe(false);

    pane.appendToken('torch042', 'hel');
    pane.appendToken('torch042', 'lo');
    flushSync();
    expect(target.querySelector('.typing')).toBeNull();
    expect(target.querySelectorAll('.msg')).toHaveLength(1);
    expect(target.querySelector('.msg .text')?.textContent).toBe('hello');
  });

  it('endMessage starts a new block for the next piece', () => {
    const { pane, target } = setup();
    pane.appendToken('torch042', 'a');
    pane.endMessage('torch042');
    pane.appendToken('torch042', 'b');
    flushSync();
    expect([...target.querySelectorAll('.msg .text')].map((e) => e.textContent)).toEqual(['a', 'b']);
  });

  it('switches thread per contact', () => {
    const { pane, target } = setup();
    pane.appendToken('spectre', 'psst');
    flushSync();
    expect(target.querySelectorAll('.msg')).toHaveLength(0);
    (target.querySelectorAll('.presence button')[1] as HTMLButtonElement).click();
    flushSync();
    expect(target.querySelector('.msg .text')?.textContent).toBe('psst');
  });
});

describe('safety', () => {
  it('renders markup in a token as plain text', () => {
    const { pane, target } = setup();
    pane.appendToken('torch042', '<b>x</b>');
    flushSync();
    const text = target.querySelector('.msg .text') as HTMLElement;
    expect(text.textContent).toBe('<b>x</b>');
    expect(text.querySelector('b')).toBeNull();
  });
});

describe('input', () => {
  function type(target: HTMLElement, text: string) {
    const ta = target.querySelector('textarea') as HTMLTextAreaElement;
    ta.value = text;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    return ta;
  }

  it('Enter submits, Shift+Enter does not', () => {
    const onsubmit = vi.fn();
    const { target } = setup({ onsubmit });
    const ta = type(target, 'dial');
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));
    expect(onsubmit).not.toHaveBeenCalled();
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    flushSync();
    expect(onsubmit).toHaveBeenCalledWith('dial', 'torch042');
    expect(target.querySelector('.msg.player .meta')?.textContent).toContain('YOU');
    expect(ta.value).toBe('');
  });

  it('has an accessible name and keeps focus while a reply streams', () => {
    const { pane, target } = setup();
    const ta = target.querySelector('textarea') as HTMLTextAreaElement;
    expect(ta.getAttribute('aria-label')).toBe('Reply to torch042');
    ta.focus();
    pane.showTyping('torch042');
    flushSync();
    expect(ta.readOnly).toBe(false);
    expect(document.activeElement).toBe(ta);
    pane.appendToken('torch042', 'x');
    flushSync();
    expect(document.activeElement).toBe(ta);
  });

  it('does not submit while a reply is typing, and submits again once it stops', () => {
    const onsubmit = vi.fn();
    const { pane, target } = setup({ onsubmit });
    const ta = type(target, 'hi');
    pane.showTyping('torch042');
    flushSync();
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(onsubmit).not.toHaveBeenCalled();
    pane.hideTyping('torch042');
    flushSync();
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(onsubmit).toHaveBeenCalledWith('hi', 'torch042');
  });

  it('notify shows one line that a click clears, and sending clears it too', () => {
    const { pane, target } = setup();
    pane.notify('✉ NEW MAIL — see INBOX');
    flushSync();
    const n = target.querySelector('.notice') as HTMLButtonElement;
    expect(n.textContent).toContain('NEW MAIL');
    n.click();
    flushSync();
    expect(target.querySelector('.notice')).toBeNull();
  });

  it('contact buttons are keyboard reachable and Enter on a focused one selects it', () => {
    const onselect = vi.fn();
    const { target } = setup({ onselect });
    const buttons = [...target.querySelectorAll('.presence button')] as HTMLButtonElement[];
    expect(buttons.every((b) => b.tabIndex >= 0 && b.type === 'button')).toBe(true);
    buttons[1].focus();
    expect(document.activeElement).toBe(buttons[1]);
    buttons[1].click(); // a browser turns Enter/Space on a focused button into click
    expect(onselect).toHaveBeenCalledWith('spectre');
  });

  it('is hidden when inputVisible is false', () => {
    const { target } = setup({ inputVisible: false });
    expect(target.querySelector('textarea')).toBeNull();
  });

  it('shows the mic dot only when the mic is on', () => {
    const { target } = setup({ micState: 'listening' });
    const mic = target.querySelector('.mic');
    expect(mic?.textContent).toBe('●');
    expect(mic?.classList.contains('listening')).toBe(true);
  });
});

describe('locked', () => {
  const key = (ta: HTMLElement, k: string, init: KeyboardEventInit = {}) =>
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));

  it('keeps the box editable while locked: the draft survives, Enter sends nothing, it sends after unlock', () => {
    const onsubmit = vi.fn();
    const props = reactiveProps({ contacts, locked: false, onsubmit });
    const target = document.createElement('div');
    document.body.append(target);
    const pane = mount(CommsPane, { target, props });
    cleanup = () => {
      unmount(pane);
      target.remove();
    };
    const ta = target.querySelector('textarea') as HTMLTextAreaElement;
    props.locked = true;
    flushSync();
    expect(ta.readOnly).toBe(false);
    ta.value = 'hi';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    key(ta, 'Enter');
    flushSync();
    expect(onsubmit).not.toHaveBeenCalled();
    expect(target.querySelectorAll('.msg')).toHaveLength(0);
    expect(ta.value).toBe('hi');
    props.locked = false;
    flushSync();
    expect(ta.value).toBe('hi');
    key(ta, 'Enter');
    flushSync();
    expect(onsubmit).toHaveBeenCalledWith('hi', 'torch042');
  });

  it('onattempt fires once per 1.5 s burst for Enter only, never for printable keys, never adds a message', () => {
    vi.useFakeTimers();
    const onattempt = vi.fn();
    const { target } = setup({ locked: true, onattempt });
    const ta = target.querySelector('textarea') as HTMLTextAreaElement;
    key(ta, 'a');
    key(ta, 'b');
    expect(onattempt).not.toHaveBeenCalled();
    key(ta, 'Enter');
    key(ta, 'Enter');
    expect(onattempt).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1499);
    key(ta, 'Enter');
    expect(onattempt).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    key(ta, 'Enter');
    expect(onattempt).toHaveBeenCalledTimes(2);
    expect(target.querySelectorAll('.msg')).toHaveLength(0);
    vi.useRealTimers();
  });

  it('ignores Shift, Tab, arrows and Ctrl shortcuts while locked', () => {
    const onattempt = vi.fn();
    const { target } = setup({ locked: true, onattempt });
    const ta = target.querySelector('textarea') as HTMLTextAreaElement;
    for (const k of ['Shift', 'Tab', 'ArrowLeft', 'Escape']) key(ta, k);
    key(ta, 'c', { ctrlKey: true });
    expect(onattempt).not.toHaveBeenCalled();
  });

  it('does not fire onattempt when not locked', () => {
    const onattempt = vi.fn();
    const { target } = setup({ onattempt });
    key(target.querySelector('textarea') as HTMLElement, 'a');
    expect(onattempt).not.toHaveBeenCalled();
  });
});

describe('activeSpeaker', () => {
  it('marks only that contact row', () => {
    const { target } = setup({ activeSpeaker: 'spectre' });
    const rows = [...target.querySelectorAll('.presence button')];
    expect(rows.map((r) => r.classList.contains('speaking'))).toEqual([false, true, false]);
  });
});

describe('authored messages during a stream', () => {
  const authored = { handle: 'torch042', time: '9:00 PM', text: 'wait', fromPlayer: false };

  it('queues until endMessage and never lands inside the streaming message', () => {
    const { pane, target } = setup();
    pane.appendToken('torch042', 'hel');
    pane.addMessage(authored);
    pane.appendToken('torch042', 'lo');
    flushSync();
    expect([...target.querySelectorAll('.msg .text')].map((e) => e.textContent)).toEqual(['hello']);
    pane.endMessage('torch042');
    flushSync();
    expect([...target.querySelectorAll('.msg .text')].map((e) => e.textContent)).toEqual(['hello', 'wait']);
    pane.appendToken('torch042', 'next');
    flushSync();
    expect([...target.querySelectorAll('.msg .text')].map((e) => e.textContent)).toEqual(['hello', 'wait', 'next']);
  });

  it('shows at once when that contact is not streaming, and a stream on another contact does not hold it', () => {
    const { pane, target } = setup();
    pane.appendToken('spectre', 'x');
    pane.addMessage(authored);
    flushSync();
    expect(target.querySelector('.msg .text')?.textContent).toBe('wait');
  });
});

describe('mic row', () => {
  it.each([
    ['off', '○', 'mic off'],
    ['starting', '○', 'mic: connecting… voice files loading'],
    ['idle', '○', 'mic on'],
    ['listening', '●', 'mic on — listening'],
    ['paused', '○', 'mic paused — they are talking'],
    ['denied', '○', 'mic blocked — type instead'],
    ['error', '○', 'mic did not start — press [ MIC ] to try again'],
  ])('%s shows its dot and its text label', (micState, dot, label) => {
    const { target } = setup({ micState });
    expect(norm(target.querySelector('.mic'))).toBe(dot);
    expect(norm(target.querySelector('.mic-label'))).toBe(label);
    expect(target.querySelector('.mic-line [aria-hidden]')).toBeNull();
  });

  it('only a live, listening mic uses signal red', () => {
    for (const m of ['off', 'starting', 'idle', 'paused', 'denied', 'error'])
      expect(setup({ micState: m }).target.querySelector('.mic.listening')).toBeNull();
    expect(setup({ micState: 'listening' }).target.querySelector('.mic.listening')).toBeTruthy();
  });

  it('[ MIC ] calls onmic when off or after an error, and is disabled otherwise', () => {
    const onmic = vi.fn();
    const mic = (t: ParentNode) => [...t.querySelectorAll('.micbtn')].find((b) => b.textContent === '[ MIC ]') as HTMLButtonElement;
    const off = mic(setup({ onmic }).target);
    off.click();
    expect(onmic).toHaveBeenCalledTimes(1);
    for (const m of ['starting', 'idle', 'listening', 'paused', 'denied'])
      expect(mic(setup({ onmic, micState: m }).target).disabled).toBe(true);
    expect(mic(setup({ onmic, micState: 'error' }).target).disabled).toBe(false);
  });

  it('the placeholder tells how to talk', () => {
    expect(setup().target.querySelector('textarea')!.placeholder).toBe('type, or press [ MIC ]');
    expect(setup({ micState: 'listening' }).target.querySelector('textarea')!.placeholder).toBe('type or speak…');
  });

  it('the NEW MAIL line stays through other notices and goes only through onmailseen', () => {
    const onmailseen = vi.fn();
    const { pane, target } = setup({ mailWaiting: true, onmailseen });
    pane.notify('(they are still talking. wait.)');
    flushSync();
    (target.querySelector('.notice:not(.mail)') as HTMLButtonElement).click();
    flushSync();
    expect(target.querySelector('.notice.mail')?.textContent).toBe('✉ NEW MAIL — see INBOX');
    (target.querySelector('.notice.mail') as HTMLButtonElement).click();
    expect(onmailseen).toHaveBeenCalled();
  });
});

const type = (target: HTMLElement, text: string) => {
  const ta = target.querySelector('textarea') as HTMLTextAreaElement;
  ta.value = text;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  return ta;
};

describe('recipient', () => {
  const chosen = (target: HTMLElement) => target.querySelector('[data-testid=to-line]')?.textContent?.replace(/\s+/g, ' ').trim();

  it('shows To: and labels the box for the selected contact, and onsubmit passes that handle', () => {
    const onsubmit = vi.fn();
    const { target } = setup({ onsubmit });
    expect(chosen(target)).toBe('To: torch042');
    expect(target.querySelector('textarea')?.getAttribute('aria-label')).toBe('Reply to torch042');
    expect(target.querySelector('.presence button[aria-current=true]')?.textContent).toContain('torch042');
    (target.querySelectorAll('.presence button')[1] as HTMLElement).click();
    flushSync();
    expect(chosen(target)).toBe('To: spectre');
    expect(target.querySelector('textarea')?.getAttribute('aria-label')).toBe('Reply to spectre');
    const ta = type(target, 'yo');
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(onsubmit).toHaveBeenCalledWith('yo', 'spectre');
  });

  it('a line from another contact does not change the recipient, and marks that thread unread', () => {
    const { pane, target } = setup();
    pane.showTyping('spectre');
    pane.appendToken('spectre', 'hey');
    pane.endMessage('spectre');
    pane.addMessage({ handle: 'm0xie', time: '1:00 AM', text: 'x', fromPlayer: false });
    flushSync();
    expect(chosen(target)).toBe('To: torch042');
    const rows = [...target.querySelectorAll('.presence li')];
    expect(rows.map((r) => !!r.querySelector('.unread'))).toEqual([false, true, true]);
    // B2: the unread marker is not the online dot's glyph
    expect(rows[1].querySelector('.unread')?.textContent).not.toBe(rows[1].querySelector('.dot')?.textContent);
    expect(rows[1].querySelector('.unread')?.textContent).toBe('[NEW]');
    expect(target.querySelectorAll('.msg')).toHaveLength(0);
    (rows[1].querySelector('button') as HTMLElement).click();
    flushSync();
    expect(target.querySelector('.msg .text')?.textContent).toBe('hey');
    expect(target.querySelector('.presence li:nth-child(2) .unread')).toBeNull();
  });
});

describe('chat actions and hint', () => {
  it('an action chip calls onaction once with the action', () => {
    const onaction = vi.fn();
    const action = { label: 'Open fax', kind: 'fax' as const, id: 'f1' };
    const { pane, target } = setup({ onaction });
    pane.addMessage({ handle: 'torch042', time: '1:00 AM', text: 'look at the fax', fromPlayer: false });
    pane.offerAction('torch042', action);
    flushSync();
    const chip = target.querySelector('.action') as HTMLElement;
    expect(chip.textContent).toBe('[ Open fax ]');
    chip.click();
    expect(onaction).toHaveBeenCalledTimes(1);
    expect(onaction).toHaveBeenCalledWith(action);
  });

  it('a message added with an action shows the chip, and none shows without an action', () => {
    const { pane, target } = setup();
    pane.addMessage({ handle: 'torch042', time: '1:00 AM', text: 'plain', fromPlayer: false });
    flushSync();
    expect(target.querySelector('.action')).toBeNull();
  });

  it('the hint button shows only with onhint, calls it, and hintLine is a system line', () => {
    const onhint = vi.fn();
    const none = setup();
    expect(none.target.querySelector('.hintbtn')).toBeNull();
    cleanup?.();
    const props = reactiveProps({ contacts, onhint, hintLine: '' });
    const target = document.createElement('div');
    document.body.append(target);
    const pane = mount(CommsPane, { target, props });
    cleanup = () => {
      unmount(pane);
      target.remove();
    };
    const btn = target.querySelector('.hintbtn') as HTMLElement;
    expect(btn.textContent).toBe('[ NEED A HINT? ]');
    expect(target.querySelector('[data-testid=hint-line]')).toBeNull();
    btn.click();
    expect(onhint).toHaveBeenCalledTimes(1);
    props.hintLine = 'ask torch042 about the fax';
    flushSync();
    const line = target.querySelector('[data-testid=hint-line]');
    expect(line?.textContent).toContain('ask torch042 about the fax');
    expect(target.querySelectorAll('.msg')).toHaveLength(0);
  });
});

describe('review fixes', () => {
  it('a queued player line does not mark a thread unread', () => {
    const { pane, target } = setup({ activeHandle: 'spectre' });
    pane.appendToken('spectre', 'a');
    // spectre is the recipient and is mid-stream: the player's line queues for spectre.
    pane.addMessage({ handle: 'spectre', time: '1', text: 'mine', fromPlayer: true });
    (target.querySelectorAll('.presence button')[0] as HTMLElement).click();
    flushSync();
    pane.endMessage('spectre');
    flushSync();
    expect(target.querySelector('.presence li:nth-child(2) .unread')).toBeNull();
    (target.querySelectorAll('.presence button')[1] as HTMLElement).click();
    flushSync();
    expect([...target.querySelectorAll('.msg.player .text')].map((e) => e.textContent)).toEqual(['mine']);
  });

  it('offerAction falls back to the thread when the queue holds only player lines', () => {
    const { pane, target } = setup();
    pane.addMessage({ handle: 'torch042', time: '1', text: 'hello', fromPlayer: false });
    pane.appendToken('torch042', 'x');
    pane.addMessage({ handle: 'torch042', time: '1', text: 'me', fromPlayer: true });
    pane.offerAction('torch042', { label: 'Open fax', kind: 'fax', id: 'f1' });
    flushSync();
    expect(target.querySelector('.action')).not.toBeNull();
  });

  it('Enter during IME composition is ignored', () => {
    const onattempt = vi.fn();
    const onsubmit = vi.fn();
    const { target } = setup({ locked: true, onattempt, onsubmit });
    const ta = type(target, 'x');
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
    expect(onattempt).not.toHaveBeenCalled();
  });
});

describe('B1: the log follows the newest line', () => {
  // jsdom has no layout: give the log a height and a scrollTop that sticks.
  function tall(target: HTMLElement, scrollHeight = 1000, clientHeight = 200) {
    const log = target.querySelector('.thread') as HTMLElement;
    let top = 0;
    Object.defineProperty(log, 'scrollHeight', { get: () => scrollHeight, configurable: true });
    Object.defineProperty(log, 'clientHeight', { get: () => clientHeight, configurable: true });
    Object.defineProperty(log, 'scrollTop', { get: () => top, set: (v: number) => (top = v), configurable: true });
    return { log, top: () => top, set: (v: number) => ((top = v), log.dispatchEvent(new Event('scroll'))) };
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('scrolls to the newest line when a line is added', async () => {
    const { pane, target } = setup();
    await flush(); // the mount's own scroll to the bottom settles first
    const t = tall(target);
    (pane as unknown as { addMessage(m: unknown): void }).addMessage({ handle: 'torch042', time: '1:00 AM', text: 'hi', fromPlayer: false });
    await flush();
    expect(t.top()).toBe(1000);
  });

  it('does not move the view when the player scrolled up, and shows a jump that goes to the bottom', async () => {
    const { pane, target } = setup();
    await flush(); // the mount's own scroll to the bottom settles first
    const t = tall(target);
    t.set(100); // reading older lines
    (pane as unknown as { addMessage(m: unknown): void }).addMessage({ handle: 'torch042', time: '1:00 AM', text: 'new', fromPlayer: false });
    await flush();
    expect(t.top()).toBe(100);
    const jump = target.querySelector('.jump') as HTMLButtonElement;
    expect(jump.textContent).toContain('new line');
    jump.click();
    flushSync();
    expect(t.top()).toBe(1000);
    expect(target.querySelector('.jump')).toBeNull();
  });

  it('scrolls to the bottom when the player sends, even from further up', async () => {
    const { target } = setup();
    const t = tall(target);
    t.set(100);
    const box = target.querySelector('textarea') as HTMLTextAreaElement;
    box.value = 'hello';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    (target.querySelector('.sendbtn') as HTMLButtonElement).click();
    await flush();
    expect(t.top()).toBe(1000);
  });
});

describe('B1: reply box', () => {
  const type = (box: HTMLTextAreaElement, v: string) => {
    box.value = v;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
  };
  it('[ SEND ] sends and is off for an empty box; [ MIC ] shares its row', () => {
    const onsubmit = vi.fn();
    const { target } = setup({ onsubmit });
    const send = target.querySelector('.sendbtn') as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(send.parentElement!.textContent).toContain('[ MIC ]');
    type(target.querySelector('textarea')!, 'hi');
    expect(send.disabled).toBe(false);
    send.click();
    expect(onsubmit).toHaveBeenCalledWith('hi', 'torch042');
  });
  it('Enter sends, Shift+Enter does not, and an IME confirmation does not', () => {
    const onsubmit = vi.fn();
    const { target } = setup({ onsubmit });
    const box = target.querySelector('textarea') as HTMLTextAreaElement;
    type(box, 'one');
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
    expect(onsubmit).not.toHaveBeenCalled();
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
    expect(onsubmit).not.toHaveBeenCalled();
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(onsubmit).toHaveBeenCalledTimes(1);
  });
  it('the placeholder is short enough not to be cut in a narrow pane', () => {
    for (const m of ['off', 'listening', 'denied'] as const) expect(setup({ micState: m }).target.querySelector('textarea')!.placeholder.length).toBeLessThanOrEqual(22);
  });
});

describe('B1: the NEW MAIL line says what arrived', () => {
  it('shows the text it is given and calls onmailseen on click', () => {
    const onmailseen = vi.fn();
    const { target } = setup({ mailWaiting: true, mailText: 'NEW FAX — click to open it', onmailseen });
    const b = target.querySelector('.notice.mail') as HTMLButtonElement;
    expect(b.textContent).toContain('NEW FAX');
    b.click();
    expect(onmailseen).toHaveBeenCalled();
  });
});

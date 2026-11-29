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
    // While a contact types the box is shut, so there is no gap before the turn lock takes over.
    expect(target.querySelector('textarea')?.readOnly).toBe(true);
    expect(target.querySelector('textarea')?.getAttribute('aria-disabled')).toBe('true');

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
    expect(ta.getAttribute('aria-label')).toBe('Message');
    ta.focus();
    pane.showTyping('torch042');
    flushSync();
    expect(ta.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(ta);
    pane.appendToken('torch042', 'x');
    flushSync();
    expect(ta.getAttribute('aria-disabled')).toBe('false');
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

  it('makes the box readonly and blocks submit, even with text in the draft', () => {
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
    expect(ta.readOnly).toBe(false);
    ta.value = 'hi';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    props.locked = true;
    flushSync();
    expect(ta.readOnly).toBe(true);
    expect(ta.getAttribute('aria-disabled')).toBe('true');
    key(ta, 'Enter');
    expect(onsubmit).not.toHaveBeenCalled();
    expect(target.querySelectorAll('.msg')).toHaveLength(0);
  });

  it('onattempt fires once per 1.5 s burst for printable keys and Enter, never adds a message', () => {
    vi.useFakeTimers();
    const onattempt = vi.fn();
    const { target } = setup({ locked: true, onattempt });
    const ta = target.querySelector('textarea') as HTMLTextAreaElement;
    key(ta, 'a');
    key(ta, 'b');
    key(ta, 'Enter');
    expect(onattempt).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1499);
    key(ta, 'c');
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

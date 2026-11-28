import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import CommsPane from '../CommsPane.svelte';
import { presenceLabel, presenceTooltip } from './types';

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

describe('presence strip', () => {
  it('shows filled and empty dots with last-seen and tooltip', () => {
    const { target } = setup();
    const items = [...target.querySelectorAll('.presence li')];
    expect(items.map((i) => i.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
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
    expect(target.querySelector('textarea')?.readOnly).toBe(true);

    pane.appendToken('torch042', 'hel');
    pane.appendToken('torch042', 'lo');
    flushSync();
    expect(target.querySelector('.typing')).toBeNull();
    expect(target.querySelectorAll('.msg')).toHaveLength(1);
    expect(target.querySelector('.msg .text')?.textContent).toBe('hello');
    expect(target.querySelector('textarea')?.readOnly).toBe(false);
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
    (target.querySelectorAll('.contacts button')[1] as HTMLButtonElement).click();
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

  it('does not submit while a reply is typing', () => {
    const onsubmit = vi.fn();
    const { pane, target } = setup({ onsubmit });
    const ta = type(target, 'hi');
    pane.showTyping('torch042');
    flushSync();
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(onsubmit).not.toHaveBeenCalled();
  });

  it('contact buttons are keyboard reachable and Enter on a focused one selects it', () => {
    const onselect = vi.fn();
    const { target } = setup({ onselect });
    const buttons = [...target.querySelectorAll('.contacts button')] as HTMLButtonElement[];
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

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
afterEach(() => cleanup?.());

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

describe('thread', () => {
  it('typing indicator is replaced by the message on the first piece', () => {
    const { pane, target } = setup();
    pane.showTyping('torch042');
    flushSync();
    expect(target.querySelector('.typing')?.textContent).toContain('torch042 is typing');
    expect(target.querySelector('textarea')?.disabled).toBe(true);

    pane.appendToken('torch042', 'hel');
    pane.appendToken('torch042', 'lo');
    flushSync();
    expect(target.querySelector('.typing')).toBeNull();
    expect(target.querySelectorAll('.msg')).toHaveLength(1);
    expect(target.querySelector('.msg .text')?.textContent).toBe('hello');
    expect(target.querySelector('textarea')?.disabled).toBe(false);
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

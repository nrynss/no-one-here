import { describe, expect, it } from 'vitest';
import { generate } from '../case/generator.js';
import { newSave } from '../../shell/app/session.js';
import { GameCore } from './index.js';
import { mutateEcho } from './echo.js';

const mk = () => {
  const g = generate(0);
  return new GameCore(g, newSave(g));
};

describe('mutateEcho', () => {
  it('swaps exactly one word and is the same for the same seed', () => {
    const line = 'i left the window open last night';
    const out = mutateEcho(line, 0);
    expect(out).toBe(mutateEcho(line, 0));
    const a = out.split(' ');
    const b = line.split(' ');
    expect(a).toHaveLength(b.length);
    expect(a.filter((w, i) => w !== b[i])).toHaveLength(1);
  });
  it('handles a one-word line', () => {
    expect(mutateEcho('hello', 3)).not.toBe('hello');
  });
});

describe('echo and disappearance beats', () => {
  it('echo waits for two real facts and fires once', () => {
    const c = mk();
    c.submit('hello torch042');
    expect(c.scheduleEcho()).toBe(false); // one fact
    c.submit('what about the site');
    expect(c.scheduleEcho()).toBe(true);
    expect(c.scheduleEcho()).toBe(false);
    const sent = c.scheduleContact()!;
    expect(sent.authorisedFragment!.id).toBe('ECHO');
  });
  it('bluffs do not count as facts', () => {
    const c = mk();
    c.denyPermission('camera');
    c.denyPermission('location');
    c.submit('hello');
    expect(c.scheduleEcho()).toBe(false);
  });
  it('the echo never unlocks anything', () => {
    const c = mk();
    c.submit('hello');
    c.submit('the site');
    c.scheduleEcho();
    expect(c.state.unlockedFragments).toEqual(['F1', 'F2']);
    const before = JSON.stringify(c.state.unlockedFragments);
    c.scheduleContact();
    expect(JSON.stringify(c.state.unlockedFragments)).toBe(before);
  });
  it('disappearance needs two fragments, marks the ally offline, and happens once', () => {
    const c = mk();
    c.submit('hello');
    expect(c.scheduleDisappearance()).toBeNull();
    c.submit('anything');
    const d = c.scheduleDisappearance(new Date('2026-01-01T21:41:00Z'))!;
    expect(d.contact.handle).toBe('torch042');
    expect(d.truncateAt).toBeGreaterThanOrEqual(18);
    expect(c.state.contactStates.ally).toMatchObject({ online: false, disappeared: true });
    expect(c.scheduleDisappearance()).toBeNull();
  });
  it('enterBeat only moves forward', () => {
    const c = mk();
    c.enterBeat(4);
    c.enterBeat(2);
    expect(c.state.currentBeat).toBe(4);
  });
});

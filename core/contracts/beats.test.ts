import { describe, expect, it } from 'vitest';
import { generate } from '../case/generator.js';
import { newSave } from '../../shell/app/session.js';
import { GameCore } from './index.js';

const mk = () => {
  const g = generate(0);
  return new GameCore(g, newSave(g));
};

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
  it('echo swaps exactly one word of the same class (wakefieldEcho), not a generic word', () => {
    const c = mk();
    c.submit('hello torch042');
    c.submit('what about the site');
    c.scheduleEcho();
    const v = c.scheduleContact()!.authorisedFragment!.value;
    const a = v.split(' ');
    const b = 'what about the site'.split(' ');
    expect(a.filter((w, i) => w !== b[i])).toHaveLength(1);
    expect(['fax', 'ledger', 'voicemail', 'phone', 'line', 'page', 'message', 'number', 'code', 'door']).toContain(a[3]);
  });
  it('a null echo defers: nothing queued, beat not marked done, a later line can still echo', () => {
    // Every line so far carries digits, so none may be echoed.
    const d = mk();
    d.submit('hi 314 there');
    d.submit('site 971 now');
    expect(d.state.shownFacts.filter((k) => !k.includes(':')).length).toBeGreaterThanOrEqual(2);
    expect(d.scheduleEcho()).toBe(false);
    expect(d.state.shownFacts).not.toContain('beat:echo');
    expect(d.scheduleContact()?.authorisedFragment?.id).not.toBe('ECHO');
    d.submit('is the fax there');
    expect(d.scheduleEcho()).toBe(true);
    expect(d.state.shownFacts).toContain('beat:echo');
  });
  it('an echo never carries a typed digit group', () => {
    const c = mk();
    c.submit('hello 086');
    c.submit('what about the site 971');
    c.scheduleEcho();
    const f = c.scheduleContact()?.authorisedFragment;
    expect(f?.value ?? '').not.toMatch(/\d/);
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

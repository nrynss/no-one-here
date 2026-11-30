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
    // Nothing in these lines can be swapped, even with the digits cut out.
    const d = mk();
    d.submit('hi 314 there');
    d.submit('kept 971 now');
    expect(d.state.shownFacts.filter((k) => !k.includes(':')).length).toBeGreaterThanOrEqual(2);
    d.submit('hello again');
    expect(d.scheduleEcho()).toBe(false);
    expect(d.state.shownFacts).not.toContain('beat:echo');
    expect(d.scheduleContact()?.authorisedFragment?.id).not.toBe('ECHO');
    d.submit('is the fax there');
    expect(d.scheduleEcho()).toBe(true);
    expect(d.state.shownFacts).toContain('beat:echo');
  });
  it('a line with a typed group is not dropped: the digits are cut out and the rest can echo', () => {
    const c = mk();
    c.submit('hello');
    c.submit('it is kept'); // nothing in these two lines can be swapped
    c.submit('the fax says 3 1 9, three one nine, 319-971'); // the only echoable line carries digits
    expect(c.scheduleEcho()).toBe(true);
    const v = c.scheduleContact()!.authorisedFragment!.value;
    expect(v).not.toMatch(/\d|\b(three|one|four)\b/i);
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
    expect(c.state.unlockedFragments).toEqual(['F1']);
    const before = JSON.stringify(c.state.unlockedFragments);
    c.scheduleContact();
    expect(JSON.stringify(c.state.unlockedFragments)).toBe(before);
  });
  it('disappearance: not on delivery, not on the turn F2 is reported; the echo comes first, the cut after', () => {
    const c = mk();
    c.submit('hello'); // F1 delivered
    expect(c.scheduleDisappearance()).toBeNull();
    c.submit('check the fax, it says 314'); // F1 found, F2 delivered
    expect(c.scheduleDisappearance()).toBeNull(); // one found
    c.submit('the voicemail says 971'); // F2 found: its acknowledgement turn
    expect(c.scheduleDisappearance()).toBeNull(); // the ack plays alone
    expect(c.scheduleEcho()).toBe(false);
    c.submit('is the fax there'); // the turn after
    expect(c.scheduleDisappearance(new Date('2026-01-01T21:41:00Z'))).toBeNull(); // the echo takes this turn
    expect(c.scheduleEcho()).toBe(true); // what the bridge does next
    expect(c.scheduleContact()?.authorisedFragment?.id).toBe('ECHO');
    expect(c.state.contactStates.ally?.disappeared).toBeFalsy();
    c.submit('hello');
    const d = c.scheduleDisappearance(new Date('2026-01-01T21:41:00Z'))!;
    expect(d.contact.handle).toBe('torch042');
    expect(d.truncateAt).toBeGreaterThanOrEqual(18);
    expect(c.state.contactStates.ally).toMatchObject({ online: false, disappeared: true });
    expect(c.scheduleDisappearance()).toBeNull();
  });
  it('disappearance with nothing to echo still cuts the turn after the F2 acknowledgement', () => {
    const c = mk();
    c.submit('hello');
    c.submit('314');
    c.submit('971');
    expect(c.scheduleDisappearance()).toBeNull();
    c.submit('zzz');
    expect(c.scheduleDisappearance()).not.toBeNull();
  });
  it('the cut turn carries no authorised line and no digit', () => {
    const c = mk();
    for (const t of ['hello', 'it says 314', '971', 'zzz']) c.submit(t);
    expect(c.scheduleDisappearance()).not.toBeNull();
    const q = c.scheduleContact();
    expect(q?.authorisedFragment?.value ?? '').not.toMatch(/\d/);
  });
  it('enterBeat only moves forward', () => {
    const c = mk();
    c.enterBeat(4);
    c.enterBeat(2);
    expect(c.state.currentBeat).toBe(4);
  });
});

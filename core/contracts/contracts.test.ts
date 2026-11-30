import { describe, expect, it } from 'vitest';
import { GameCore } from './index.js';
import type { D1Classifier } from '../parser/index.js';
import { generate } from '../case/generator.js';
import type { SaveState } from '../case/types.js';
import { MockCastEngine } from '../../cast/mock.js';

const fresh = (seed: number): SaveState => ({
  seed,
  unlockedFragments: [],
  shownFacts: [],
  contactStates: {},
  currentBeat: 0,
  endingReached: null,
  createdAt: '2000-01-01T00:00:00.000Z',
  updatedAt: '2000-01-01T00:00:00.000Z',
});

const make = () => {
  const graph = generate(0);
  return { graph, core: new GameCore(graph, fresh(0)) };
};

describe('GameCore', () => {
  it('correct input unlocks the right gate', () => {
    const { graph, core } = make();
    const r = core.submit(graph.gates[0]!.solution);
    expect(r.unlockedFragment?.id).toBe('F1');
    expect(core.state.unlockedFragments).toEqual(['F1']);
  });

  it('the first line after the handle counts as the greeting, whatever it says', () => {
    const { core } = make();
    const r = core.submit('what is the weather like');
    expect(r.facts).toEqual(['greeting']);
    expect(r.unlockedFragment?.id).toBe('F1');
  });

  it('a line with no letters or digits is not a greeting', () => {
    const { core } = make();
    expect(core.submit('?!...').unlockedFragment).toBeNull();
    expect(core.state.unlockedFragments).toEqual([]);
  });

  it('the widening is for the first gate only: a later line that matches nothing does not unlock by itself', () => {
    const { core } = make();
    core.submit('hello'); // F1
    core.submit('it says 314'); // F1 found, F2 delivered
    core.submit('971'); // F2 found
    const r = core.submit('what is the weather like');
    expect(r.unlockedFragment).toBeNull();
    expect(r.nudge).toEqual({ gate: 'G3', rung: 1 });
  });

  it('a where-kept ask before F1 is remembered, and the first line still counts as the greeting', () => {
    const { core } = make();
    expect(core.submit('tell me about the site').facts).toEqual(['where-kept', 'greeting']);
    expect(core.asked('where-kept')).toBe(true);
  });

  it('the archive opens only once F2 is found and the file was asked about', () => {
    const { core } = make();
    core.submit('hello');
    expect(core.submit('what about the site?').unlockedFragment).toBeNull(); // F1 is the open lead
    core.submit('314'); // F2 delivered
    expect(core.submit('971').unlockedFragment?.id).toBe('F3'); // asked earlier: counts now
  });

  it('does not mutate the state passed in', () => {
    const graph = generate(0);
    const s = fresh(0);
    new GameCore(graph, s).submit('hello');
    expect(s.unlockedFragments).toEqual([]);
  });

  it('delivers an authorised fragment on the next scheduleContact(), once', () => {
    const { graph, core } = make();
    expect(core.scheduleContact()).toBeNull();
    const frag = core.submit('hello there').unlockedFragment!;
    core.authorise(frag);
    core.authorise(frag);
    const c = core.scheduleContact();
    expect(c?.authorisedFragment?.id).toBe('F1');
    expect(c?.id).toBe(graph.contacts[0]!.id);
    expect(core.scheduleContact()).toBeNull();
  });

  it('feeds the mock cast engine through GenerateOpts', async () => {
    const { core } = make();
    core.authorise(core.submit('hello').unlockedFragment!);
    const c = core.scheduleContact()!;
    const mock = new MockCastEngine([['hi', ' there']]);
    const out: string[] = [];
    for await (const t of mock.generate({
      characterCard: c.cardPath,
      conversationHistory: [],
      authorisedFragment: c.authorisedFragment,
      maxTokens: 60,
    }))
      out.push(t);
    expect(out.join('')).toBe('hi there');
    expect(mock.calls[0]!.authorisedFragment?.id).toBe('F1');
  });

  it('a denied-permission bluff fires exactly once and changes no gate', () => {
    const { core } = make();
    const first = core.denyPermission('location');
    expect(first).toMatch(/where you live/);
    expect(core.denyPermission('location')).toBeNull();
    expect(core.denyPermission('microphone')).not.toBeNull();
    expect(core.state.unlockedFragments).toEqual([]);
    expect(core.submit('hello').unlockedFragment?.id).toBe('F1');
  });

  it('bluff persists across a reload of the same state', () => {
    const { graph, core } = make();
    core.denyPermission('camera');
    const again = new GameCore(graph, core.state);
    expect(again.denyPermission('camera')).toBeNull();
  });
});

describe('GameCore d1 rung (submitAsync)', () => {
  const withD1 = (d1: D1Classifier) => {
    const graph = generate(0);
    return new GameCore(graph, fresh(0), undefined, [], d1);
  };

  it('works with no classifier, same as submit', async () => {
    const { core } = make();
    expect((await core.submitAsync('hello')).unlockedFragment?.id).toBe('F1');
  });

  it('a confident d1 answer for a contract fact unlocks the gate', async () => {
    const core = withD1(async (_i, c) => (c.factKey === 'greeting' ? { factKey: 'greeting', confidence: 0.9 } : null));
    const r = await core.submitAsync('good evening, anyone about');
    expect(r.facts).toEqual(['greeting']);
    expect(r.unlockedFragment?.id).toBe('F1');
  });

  it('ignores a fact key the contracts do not allow', async () => {
    const core = withD1(async () => ({ factKey: 'invented-fact', confidence: 0.99 }));
    const r = await core.submitAsync('good evening, anyone about');
    expect(r.facts).not.toContain('invented-fact'); // only the first-line greeting widening applies
    expect(core.state.shownFacts).not.toContain('invented-fact');
  });

  it('d1 cannot skip the gates: a where-kept answer before F1 opens nothing but the greeting gate', async () => {
    const core = withD1(async (_i, c) => ({ factKey: c.factKey, confidence: 0.95 }));
    const r = await core.submitAsync('zzz');
    expect(r.facts).toEqual(['greeting', 'where-kept']); // d1 may name where-kept; G3 still needs F2 found
    expect(r.unlockedFragment?.id).toBe('F1');
    expect(core.state.unlockedFragments).toEqual(['F1']);
  });

  it('a failing classifier falls back to the base layer', async () => {
    const core = withD1(async () => {
      throw new Error('d1 down');
    });
    expect((await core.submitAsync('hello')).unlockedFragment?.id).toBe('F1');
  });
});

describe('nudge ladder (horror-tone rule 8)', () => {
  const atG3 = () => {
    const graph = generate(0);
    const core = new GameCore(graph, fresh(0));
    core.submit('hello'); // F1
    core.submit('314'); // F1 found, F2 delivered
    core.submit('971'); // F2 found
    return core;
  };

  it('rung 1, rung 2, then the real fragment on the third unanswered turn', () => {
    const core = atG3();
    expect(core.submit('zzz').nudge).toEqual({ gate: 'G3', rung: 1 });
    expect(core.submit('zzz').nudge).toEqual({ gate: 'G3', rung: 2 });
    const third = core.submit('zzz');
    expect(third.nudge).toBeUndefined();
    expect(third.unlockedFragment?.id).toBe('F3');
    expect(core.state.unlockedFragments).toEqual(['F1', 'F2', 'F3']);
  });

  it('counts per gate: a turn that matches a contract does not count and a real answer still unlocks', () => {
    const core = atG3();
    core.submit('zzz');
    core.submit('zzz');
    expect(core.submit('where is the case file kept?').unlockedFragment?.id).toBe('F3');
  });

  it('a turn that reads a fact not yet shown is not a miss', () => {
    const core = new GameCore(generate(0), fresh(0));
    core.submit('hello');
    core.submit('314');
    core.submit('971');
    const r = core.submit('what about the site'); // where-kept is new: it opens G3
    expect(r.nudge).toBeUndefined();
    expect(r.unlockedFragment?.id).toBe('F3');
  });

  it('nothing is pending once every gate is open: no nudge', () => {
    const core = atG3();
    core.submit('site'); // F3 delivered
    core.submit('086'); // F3 found
    expect(core.submit('zzz').nudge).toBeUndefined();
  });

  it('activeContact skips a contact who has disappeared', () => {
    const graph = generate(0);
    const core = new GameCore(graph, fresh(0));
    expect(core.activeContact()?.id).toBe('ally');
    core.state.contactStates.ally = { online: false, lastSeen: null, disappeared: true };
    expect(core.activeContact()?.id).toBe('watcher');
  });

  it('R1: a keyword line that only repeats the greeting still climbs the ladder to F3', () => {
    const core = new GameCore(generate(0), fresh(0));
    const got: (string | undefined)[] = [];
    for (let i = 0; i < 24; i++) got.push(core.submit('hello, is anyone here?').unlockedFragment?.id);
    expect(got.indexOf('F1')).toBe(0);
    expect(got.indexOf('F2')).toBe(5); // F1 is the open lead: five turns, then the floor accepts it and F2 arrives
    expect(got.indexOf('F3')).toBe(13); // five more for F2, then the ladder: found turn is free, rung 1, rung 2, F3
  });

  it('the first-line widening applies only before any fragment: junk later reads no fact', () => {
    const st = fresh(0);
    st.unlockedFragments = ['F1', 'F2']; // an old save with no 'greeting' recorded: both count as found
    const core = new GameCore(generate(0), st);
    const r = core.submit('zzz');
    expect(r.facts).toEqual([]);
    expect(r.nudge).toEqual({ gate: 'G3', rung: 1 });
  });
});

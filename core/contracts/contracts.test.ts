import { describe, expect, it } from 'vitest';
import { GameCore } from './index.js';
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

  it('wrong input does not advance state', () => {
    const { core } = make();
    const r = core.submit('what is the weather like');
    expect(r.unlockedFragment).toBeNull();
    expect(core.state.unlockedFragments).toEqual([]);
    expect(core.state.currentBeat).toBe(0);
  });

  it('does not unlock a gate whose facts are missing', () => {
    const { core } = make();
    expect(core.submit('tell me about the site').unlockedFragment).toBeNull();
  });

  it('site question works once F1 is held', () => {
    const { core } = make();
    core.submit('hello');
    expect(core.submit('what about the site?').unlockedFragment?.id).toBe('F2');
    expect(core.submit('what about the site?').unlockedFragment?.id).toBe('F3');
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

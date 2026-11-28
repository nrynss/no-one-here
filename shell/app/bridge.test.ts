import { describe, expect, it } from 'vitest';
import { generate } from '../../core/case/generator.js';
import { GameCore } from '../../core/contracts/index.js';
import { MockCastEngine } from '../../cast/mock.js';
import type { CastEngine, GenerateOpts } from '../../cast/harness.js';
import { newSave } from './session.js';
import { Bridge, BEAT1_WAITING, BEAT1_WHO, FALLBACK_LINE, type UiPort } from './bridge.js';
import { DENYLIST } from './denylist.js';

function rig(script: string[][], opts: { cast?: CastEngine; fallbackMs?: number } = {}) {
  const graph = generate(0); // WAKEFIELD: ally torch042, F1 fax 314, F2 chat 971, F3 archive 086
  const core = new GameCore(graph, newSave(graph), undefined, DENYLIST);
  const cast = new MockCastEngine(script);
  const log: string[] = [];
  const text: Record<string, string> = {};
  const spoken: string[] = [];
  const saves: number[] = [];
  const ui: UiPort = {
    showTyping: (h) => log.push(`typing:${h}`),
    hideTyping: (h) => log.push(`untyping:${h}`),
    appendToken: (h, t) => ((text[h] = (text[h] ?? '') + t), log.push(`tok:${h}`)),
    endMessage: (h) => log.push(`end:${h}`),
    addMessage: (m) => ((text[m.handle] = (text[m.handle] ?? '') + m.text), log.push(`msg:${m.handle}`)),
    setPresence: (h, on, seen) => log.push(`presence:${h}:${on}:${seen ?? ''}`),
    deliver: (f) => log.push(`deliver:${f.id}`),
    deliverColdOpen: () => log.push('coldopen'),
  };
  const bridge = new Bridge({
    graph,
    core,
    cast: opts.cast ?? cast,
    tts: {
      speak: async (_v, s) => {
        let all = '';
        for await (const t of s) all += t;
        spoken.push(all);
      },
    },
    ui,
    denylist: DENYLIST,
    loadCard: async (c) => `card:${c.handle}`,
    onSave: () => saves.push(core.state.unlockedFragments.length),
    sleep: async () => {},
    fallbackMs: opts.fallbackMs,
  });
  return { graph, core, cast, bridge, log, text, spoken, saves };
}

describe('Bridge', () => {
  it('shows typing, streams filtered tokens to the pane and the voice together, then hides typing', async () => {
    const r = rig([['hi. call ', '212-867-', '5309 now, ', 'or mail bob@gmail.com ', 'at openai ok']]);
    await r.bridge.onPlayerInput('hi torch042, i am here');
    expect(r.log.indexOf('typing:torch042')).toBeLessThan(r.log.indexOf('tok:torch042'));
    expect(r.log.at(-2)).toBe('untyping:torch042');
    expect(r.log.at(-1)).toBe('end:torch042');
    const shown = r.text.torch042!;
    expect(shown).not.toMatch(/212|867|5309|gmail|openai/i); // split across tokens, still caught
    await new Promise((res) => setTimeout(res, 0));
    expect(r.spoken[0]).toBe(shown); // the voice hears exactly what the pane shows
  });

  it('a model that says the magic words unlocks nothing', async () => {
    const r = rig([['the site is here. group 971. hi hello hey']]);
    await r.bridge.startBeat2();
    expect(r.core.state.unlockedFragments).toEqual([]);
    expect(r.core.state.shownFacts).toEqual([]);
    expect(r.cast.calls[0]!.authorisedFragment).toBeUndefined();
  });

  it('a player unlock authorises the fragment, delivers it, saves, and the model gets it', async () => {
    const r = rig([['ok.']]);
    await r.bridge.onPlayerInput('hi torch042');
    expect(r.core.state.unlockedFragments).toEqual(['F1']);
    expect(r.log).toContain('deliver:F1');
    expect(r.saves).toEqual([1]);
    expect((r.cast.calls[0] as GenerateOpts).authorisedFragment?.id).toBe('F1');
    expect(r.cast.calls[0]!.maxTokens).toBeLessThanOrEqual(60);
  });

  it('falls back to the in-fiction line, then the authorised text, when the model is too slow', async () => {
    const slow: CastEngine = {
      ready: async () => {},
      async *generate() {
        await new Promise((r) => setTimeout(r, 200));
        yield 'late';
      },
      dispose() {},
    };
    const r = rig([], { cast: slow, fallbackMs: 10 });
    await r.bridge.onPlayerInput('hello');
    expect(r.text.torch042).toContain(FALLBACK_LINE);
    expect(r.text.torch042).toContain('Group 314');
    expect(r.text.torch042).not.toContain('late');
  });

  it('falls back when the model throws', async () => {
    const broken: CastEngine = {
      ready: async () => {},
      // eslint-disable-next-line require-yield
      async *generate() {
        throw new Error('no webgpu');
      },
      dispose() {},
    };
    const r = rig([], { cast: broken });
    await r.bridge.onPlayerInput('hello');
    expect(r.text.torch042).toContain(FALLBACK_LINE);
  });

  it('echo: after two facts the authorised text is the core mutation, not model text', async () => {
    const r = rig([['a'], ['b'], ['c'], ['d'], ['e']]);
    await r.bridge.onPlayerInput('hello torch042');
    await r.bridge.onPlayerInput('tell me about the site please'); // F2 turn
    await r.bridge.onPlayerInput('tell me about the site'); // site-pointer fact, F3
    await r.bridge.onPlayerInput('the ally goes quiet'); // the disappearance turn comes first
    await r.bridge.onPlayerInput('i was very lonely tonight');
    const echoCall = r.cast.calls.find((c) => c.authorisedFragment?.id === 'ECHO');
    expect(echoCall).toBeDefined();
    const echoed = echoCall!.authorisedFragment!.value;
    expect(echoed).not.toBe('i was very lonely tonight');
    const a = echoed.split(' ');
    const b = 'i was very lonely tonight'.split(' ');
    expect(a.length).toBe(b.length);
    expect(a.filter((w, i) => w !== b[i]).length).toBe(1);
  });

  it('disappearance: the ally is cut mid-sentence, flips offline once, and another contact answers next', async () => {
    const long = ['this is a very long sentence the ally never gets to finish saying aloud'];
    const r = rig([['x'], ['y'], long, ['z']]);
    await r.bridge.onPlayerInput('hi torch042'); // F1
    await r.bridge.onPlayerInput('anything'); // F2
    await r.bridge.onPlayerInput('still there?'); // no unlock, 2 fragments out: the cut-off
    expect(r.text.torch042!.length).toBeLessThan(40);
    const flips = r.log.filter((l) => l.startsWith('presence:torch042:false'));
    expect(flips).toHaveLength(1);
    expect(r.log.indexOf(flips[0]!)).toBeGreaterThan(r.log.lastIndexOf('end:torch042') - 1);
    expect(r.core.state.contactStates.ally!.disappeared).toBe(true);
    await r.bridge.onPlayerInput('the site, what about the site');
    expect(r.log).toContain('deliver:F3');
    expect(r.text.spectre).toBeDefined(); // the watcher carries F3: the case is still solvable
  });

  it('Beat 1 is scripted: no model call, the handle never reaches the core', async () => {
    const r = rig([['x']]);
    const run = r.bridge.runBeat1();
    await Promise.resolve();
    await Promise.resolve();
    await r.bridge.onPlayerInput('xX_hello_Xx'); // the handle
    await run;
    expect(r.text.torch042).toBe(BEAT1_WHO + BEAT1_WAITING);
    expect(r.log).toContain('coldopen');
    expect(r.cast.calls).toHaveLength(0);
    expect(r.core.state.shownFacts).toEqual([]);
    expect(r.core.state.currentBeat).toBe(2);
  });

  it('a refused permission gets its bluff once and nothing else happens', () => {
    const r = rig([]);
    r.bridge.bluff('camera', r.graph.contacts[3]!);
    r.bridge.bluff('camera', r.graph.contacts[3]!);
    expect(r.log.filter((l) => l.startsWith('msg:'))).toHaveLength(1);
    expect(r.core.state.unlockedFragments).toEqual([]);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { generate } from '../../core/case/generator.js';
import { GameCore } from '../../core/contracts/index.js';
import { MockCastEngine } from '../../cast/mock.js';
import type { CastEngine, GenerateOpts } from '../../cast/harness.js';
import { newSave } from './session.js';
import { Bridge, BEAT1_WAITING, BEAT1_WHO, FALLBACK_LINE, type UiPort } from './bridge.js';
import { DENYLIST } from './denylist.js';
import { TurnLock } from './turn-lock.js';

function rig(script: string[][], opts: { cast?: CastEngine; fallbackMs?: number; stallMs?: number; lock?: TurnLock; speakEnds?: () => Promise<void> } = {}) {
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
        await opts.speakEnds?.();
      },
    },
    ui,
    denylist: DENYLIST,
    loadCard: async (c) => `card:${c.handle}`,
    onSave: () => saves.push(core.state.unlockedFragments.length),
    sleep: async () => {},
    fallbackMs: opts.fallbackMs,
    stallMs: opts.stallMs,
    lock: opts.lock,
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

  it('R3: input during Beat 1 never reaches the core or the model, even before the handle prompt', async () => {
    const r = rig([['x']]);
    const run = r.bridge.runBeat1();
    await r.bridge.onPlayerInput('hi torch042'); // typed in the first seconds, before the waiter exists
    await r.bridge.onPlayerInput('hello');
    expect(r.core.state.shownFacts).toEqual([]);
    expect(r.core.state.unlockedFragments).toEqual([]);
    expect(r.cast.calls).toHaveLength(0);
    await Promise.resolve();
    await Promise.resolve();
    await r.bridge.onPlayerInput('handle');
    await run;
    await r.bridge.onPlayerInput('hi torch042'); // Beat 2 has begun: now it counts
    expect(r.core.state.unlockedFragments).toEqual(['F1']);
  });

  it('R6: a stream that stops after one token is cut, and the next input is still answered', async () => {
    let n = 0;
    const stalls: CastEngine = {
      ready: async () => {},
      async *generate() {
        if (n++ === 0) {
          yield 'one ';
          await new Promise(() => {}); // never yields again
        }
        yield 'second reply works';
      },
      dispose() {},
    };
    const r = rig([], { cast: stalls, stallMs: 20 });
    await r.bridge.onPlayerInput('hello');
    expect(r.text.torch042).toContain('one');
    expect(r.log.at(-2)).toBe('untyping:torch042');
    await r.bridge.onPlayerInput('anything');
    expect(r.text.torch042).toContain('second reply works');
  });

  it('R6: after the cut point no further token is awaited', async () => {
    let asked = 0;
    let call = 0;
    const cast: CastEngine = {
      ready: async () => {},
      async *generate() {
        const third = call++ === 2;
        for (const t of ['this is a long sentence the ally ', 'will not finish ', 'saying']) {
          if (third) asked++;
          yield t;
        }
        if (third) await new Promise(() => {});
      },
      dispose() {},
    };
    const r = rig([], { cast, stallMs: 3000 });
    await r.bridge.onPlayerInput('hello'); // F1
    await r.bridge.onPlayerInput('anything'); // F2
    await r.bridge.onPlayerInput('still there?'); // disappearance, cut at 18..37 chars
    expect(asked).toBeLessThanOrEqual(3); // the old loop waited for a 4th token and sat out the stall timer
  });

  it('R8: the echo is saved when it is scheduled', async () => {
    const r = rig([['a'], ['b'], ['c'], ['d'], ['e']]);
    await r.bridge.onPlayerInput('hello torch042');
    await r.bridge.onPlayerInput('tell me about the site please');
    await r.bridge.onPlayerInput('tell me about the site');
    await r.bridge.onPlayerInput('the ally goes quiet');
    const before = r.saves.length;
    await r.bridge.onPlayerInput('i was very lonely tonight'); // echo scheduled here, no unlock
    expect(r.core.state.shownFacts).toContain('beat:echo');
    expect(r.saves.length).toBe(before + 1);
  });
});

describe('Bridge with a turn lock', () => {
  const deferred = () => {
    let end!: () => void;
    const p = new Promise<void>((r) => (end = r));
    return { p, end };
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('holds from the moment input is accepted until the voice ends, and drops input meanwhile', async () => {
    const d = deferred();
    const lock = new TurnLock();
    const r = rig([['hi. ', 'there.'], ['second.']], { lock, speakEnds: () => d.p });
    const run = r.bridge.onPlayerInput('hi torch042, i am here');
    expect(lock.busy).toBe(true); // before any model work
    expect(r.log[0]).toBe('typing:torch042'); // the cue is up from accept
    await tick();
    await tick();
    expect(r.log).toContain('end:torch042'); // every token shown...
    expect(lock.busy).toBe(true); // ...and still locked: the voice has not ended
    const before = r.log.length;
    await r.bridge.onPlayerInput('anyone there'); // dropped
    expect(r.log.length).toBe(before);
    expect(r.core.state.shownFacts).not.toContain('anyone there');
    d.end();
    await run;
    expect(lock.busy).toBe(false);
  });

  it('releases the hold and hides the cue when no contact is scheduled', async () => {
    const lock = new TurnLock();
    const r = rig([['x']], { lock });
    r.core.scheduleContact = () => null;
    await r.bridge.onPlayerInput('hello');
    expect(lock.busy).toBe(false);
    expect(r.log.at(-1)).toBe('untyping:torch042');
  });

  it('queues an authored line until the open contact message has ended', async () => {
    const gate = deferred();
    const slow: CastEngine = {
      async *generate() {
        yield 'hello there, i have been waiting for you a long time. ';
        await gate.p; // the message stays open here
        yield 'two.';
      },
    } as unknown as CastEngine;
    const r = rig([], { cast: slow, lock: new TurnLock() });
    const run = r.bridge.onPlayerInput('hi torch042, i am here');
    await tick();
    await tick();
    expect(r.log).toContain('tok:torch042');
    const other = r.graph.contacts[1]!;
    r.bridge.say(other, 'authored line'); // arrives mid-stream
    expect(r.log).not.toContain(`msg:${other.handle}`);
    gate.end();
    await run;
    expect(r.log).toContain(`msg:${other.handle}`);
    expect(r.log.indexOf('end:torch042')).toBeLessThan(r.log.indexOf(`msg:${other.handle}`));
  });

  it('say and bluff take a hold until their voice ends', async () => {
    const d = deferred();
    const lock = new TurnLock();
    const r = rig([['x']], { lock, speakEnds: () => d.p });
    r.bridge.say(r.graph.contacts[0]!, 'line one');
    r.bridge.say(r.graph.contacts[0]!, 'line two');
    expect(lock.busy).toBe(true);
    d.end();
    await tick();
    await tick();
    await tick();
    expect(lock.busy).toBe(false);
  });

  it('does not wait for a voice that never ends, longer than 75 s', async () => {
    vi.useFakeTimers();
    try {
      const lock = new TurnLock({ warn: () => {} });
      const r = rig([['hi. ']], { lock, speakEnds: () => new Promise<void>(() => {}) });
      let done = false;
      void r.bridge.onPlayerInput('hi torch042, i am here').then(() => (done = true));
      await vi.advanceTimersByTimeAsync(31_000);
      expect(lock.busy).toBe(false); // the lock's 30 s stall watchdog
      await vi.advanceTimersByTimeAsync(45_000);
      expect(done).toBe(true); // the bridge's own cap, so the queue moves on
    } finally {
      vi.useRealTimers();
    }
  });

  it('four queued 10 s lines keep the lock shut until the last one ends', async () => {
    vi.useFakeTimers();
    try {
      const lock = new TurnLock({ warn: () => {} });
      const r = rig([['x']], { lock, speakEnds: () => new Promise<void>((res) => setTimeout(res, 10_000)) });
      for (let i = 0; i < 4; i++) r.bridge.say(r.graph.contacts[0]!, `line ${i}`);
      await vi.advanceTimersByTimeAsync(35_000); // past the 30 s stall: only a touch at each voice start keeps it
      expect(lock.busy).toBe(true);
      await vi.advanceTimersByTimeAsync(6_000);
      expect(lock.busy).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a generate() that throws at once leaks neither the stream flag nor the hold', async () => {
    const lock = new TurnLock();
    const bad = { generate() { throw new Error('no worker'); } } as unknown as CastEngine;
    const r = rig([], { cast: bad, lock });
    await r.bridge.onPlayerInput('hi torch042, i am here');
    expect(lock.busy).toBe(false);
    expect(r.text.torch042).toContain(FALLBACK_LINE); // read as a failed stream
    r.bridge.say(r.graph.contacts[1]!, 'later line');
    expect(r.log).toContain(`msg:${r.graph.contacts[1]!.handle}`); // not stuck in the queue
  });
});

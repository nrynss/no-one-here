import { describe, expect, it, vi } from 'vitest';
import { generate } from '../../core/case/generator.js';
import { GameCore } from '../../core/contracts/index.js';
import { MockCastEngine } from '../../cast/mock.js';
import type { CastEngine, GenerateOpts } from '../../cast/harness.js';
import { newSave } from './session.js';
import { AUTHORED_FIRST, Bridge, BEAT1_WAITING, BEAT1_WHO, FALLBACK_LINE, VOICE_FIRST, type UiPort } from './bridge.js';
import { DENYLIST } from './denylist.js';
import { TurnLock } from './turn-lock.js';
import { closeLine, dialerHint, mediumLine, nudge } from './nudges.js';
import { pick } from './interrupts.js';

function rig(script: string[][], opts: { cast?: CastEngine; fallbackMs?: number; stallMs?: number; lock?: TurnLock; speakEnds?: (alive?: () => void) => Promise<void>; startGate?: () => Promise<void>; lines?: string[] } = {}) {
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
      speak: async (_v, s, onStart, alive) => {
        let all = '';
        let started = false;
        for await (const t of s) {
          all += t;
          if (!started) {
            started = true;
            await opts.startGate?.(); // the first sound starts here, as the first sentence is done
            onStart?.();
          }
        }
        spoken.push(all);
        if (!started) onStart?.();
        await opts.speakEnds?.(alive);
      },
      ...(opts.lines ? { speakLine: async (v: string, t: string, onStart?: () => void) => { await opts.startGate?.(); onStart?.(); opts.lines!.push(`${v}|${t}`); } } : {}),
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
  it("the voice's first reply is the authored line, voiced whole; later replies come from the model", async () => {
    const lines: string[] = [];
    const r = rig([['model one'], ['model two']], { lines });
    const voice = { ...r.graph.contacts.find((c) => c.id === 'voice')!, authorisedFragment: r.graph.fragments[0] };
    const unlocked = [...r.core.state.unlockedFragments];
    await r.bridge.scheduleNextContact(voice);
    expect(lines).toEqual([`${voice.voiceId}|${VOICE_FIRST}`]);
    expect(r.cast.calls).toHaveLength(0);
    expect(r.text[voice.handle]).toBe('you called.');
    expect(r.core.state.unlockedFragments).toEqual(unlocked); // it grants nothing
    await r.bridge.scheduleNextContact(voice);
    expect(r.cast.calls).toHaveLength(1);
    expect(r.text[voice.handle]).toBe('you called.model one');
  });

  it("the voice's first reply stays generated when it carries the echo or a cut-off line", async () => {
    const lines: string[] = [];
    const r = rig([['echo text'], ['cut text here'], ['later']], { lines });
    const voice = r.graph.contacts.find((c) => c.id === 'voice')!;
    await r.bridge.scheduleNextContact({ ...voice, authorisedFragment: { id: 'ECHO', medium: 'chat', value: 'x', verified: false } });
    await r.bridge.scheduleNextContact(voice, 3);
    // An ordinary turn after a generated first turn is not the authored line either.
    await r.bridge.scheduleNextContact({ ...voice, authorisedFragment: r.graph.fragments[0] });
    expect(r.cast.calls).toHaveLength(3);
    expect(lines).toEqual([]);
    expect(AUTHORED_FIRST).toEqual({ voice: VOICE_FIRST });
  });

  it('an authored line goes to speakLine (the audio pack) whole, not through speak', async () => {
    const lines: string[] = [];
    const r = rig([], { lines });
    const c = r.graph.contacts[0]!;
    r.bridge.say(c, 'authored line');
    await new Promise((res) => setTimeout(res, 0));
    expect(lines).toEqual([`${c.voiceId}|authored line`]);
    expect(r.spoken).toEqual([]);
  });

  it('shows typing, streams filtered tokens to the pane and the voice together, then hides typing', async () => {
    const r = rig([['hi. call ', '212-867-', '5309 now, ', 'or mail bob@gmail.com ', 'at openai ok']]);
    await r.bridge.onPlayerInput('hi torch042, i am here');
    expect(r.log.indexOf('typing:torch042')).toBeLessThan(r.log.indexOf('tok:torch042'));
    const end = r.log.indexOf('end:torch042');
    expect(r.log[end - 1]).toBe('untyping:torch042');
    const shown = r.text.torch042!.replace(mediumLine('ally', 'fax')!, ''); // the scripted "look at the fax" line follows the model's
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
    await r.bridge.onPlayerInput('314'); // F1 found, F2 delivered
    await r.bridge.onPlayerInput('971'); // F2 found: its acknowledgement turn, nothing else
    await r.bridge.onPlayerInput('i was very lonely tonight'); // the turn after: the echo goes first, the cut after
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
    await r.bridge.onPlayerInput('314'); // F1 found, F2 delivered
    await r.bridge.onPlayerInput('971'); // F2 found
    await settle();
    const before = r.text.torch042!.length; // the medium lines said so far are scripted and whole
    await r.bridge.onPlayerInput('still there?'); // no unlock, 2 fragments out: the cut-off
    await settle();
    expect(r.text.torch042!.length - before).toBeLessThan(40);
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
    await settle(); // the first line is voiced before the handle prompt
    await r.bridge.onPlayerInput('xX_hello_Xx'); // the handle
    await run;
    expect(r.text.torch042).toBe(BEAT1_WHO + BEAT1_WAITING);
    expect(r.log).toContain('coldopen');
    expect(r.cast.calls).toHaveLength(0);
    expect(r.core.state.shownFacts).toEqual([]);
    expect(r.core.state.currentBeat).toBe(2);
  });

  it('a refused permission gets its bluff once and nothing else happens', async () => {
    const r = rig([]);
    r.bridge.bluff('camera', r.graph.contacts[3]!);
    r.bridge.bluff('camera', r.graph.contacts[3]!);
    await settle();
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
    await settle();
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
    expect(r.log[r.log.indexOf('end:torch042') - 1]).toBe('untyping:torch042');
    await r.bridge.onPlayerInput('314'); // reports F1: the next lead arrives and the reply is voiced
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
    await r.bridge.onPlayerInput('314'); // F2
    await r.bridge.onPlayerInput('971'); // F2 found
    await r.bridge.onPlayerInput('still there?'); // disappearance, cut at 18..37 chars
    expect(asked).toBeLessThanOrEqual(3); // the old loop waited for a 4th token and sat out the stall timer
  });

  it('R8: the echo is saved when it is scheduled', async () => {
    const r = rig([['a'], ['b'], ['c'], ['d'], ['e']]);
    await r.bridge.onPlayerInput('hello torch042');
    await r.bridge.onPlayerInput('314');
    await r.bridge.onPlayerInput('971');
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
    for (let i = 0; i < 6; i++) await tick(); // the scripted "check the fax" line plays out too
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

  it('model text is not shown before its voice starts, and the typing cue stays up until then', async () => {
    const start = deferred();
    const lock = new TurnLock();
    const r = rig([['hi. ', 'there.']], { lock, startGate: () => start.p });
    const run = r.bridge.onPlayerInput('hi torch042, i am here');
    await settle();
    expect(r.spoken).toEqual([]); // the voice is still waiting for its first sound
    expect(r.log).not.toContain('tok:torch042');
    expect(r.log).not.toContain('untyping:torch042');
    expect(lock.busy).toBe(true);
    start.end(); // the first sound starts
    await run;
    expect(r.text.torch042!.startsWith('hi. there.')).toBe(true);
    expect(r.log.indexOf('tok:torch042')).toBeLessThan(r.log.indexOf('untyping:torch042'));
  });

  it('model text still shows after 12 s when the voice never starts, and the lock lets go', async () => {
    vi.useFakeTimers();
    try {
      const lock = new TurnLock({ warn: () => {} });
      const r = rig([['hi. ']], { lock, startGate: () => new Promise<void>(() => {}) });
      void r.bridge.onPlayerInput('hi torch042, i am here');
      await vi.advanceTimersByTimeAsync(11_000);
      expect(r.log).not.toContain('tok:torch042');
      await vi.advanceTimersByTimeAsync(2_000);
      expect(r.text.torch042).toBe('hi. ');
      expect(r.log).toContain('untyping:torch042');
      await vi.advanceTimersByTimeAsync(170_000); // the scripted follow-up line also waits out its cap
      expect(lock.busy).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('an authored line shows after the earlier voice has ended, not when it is queued', async () => {
    const end = deferred();
    const r = rig([['one two three. ']], { lock: new TurnLock(), speakEnds: () => end.p });
    void r.bridge.onPlayerInput('hi torch042, i am here');
    await settle();
    expect(r.text.torch042).toBe('one two three. '); // the model voice is playing
    const other = r.graph.contacts[1]!;
    r.bridge.say(other, 'authored line');
    await settle();
    expect(r.log).not.toContain(`msg:${other.handle}`); // queued behind the voice
    end.end();
    await settle();
    expect(r.text[other.handle]).toBe('authored line');
  });

  it('an authored line waits for its own voice start, and shows after 12 s at most', async () => {
    vi.useFakeTimers();
    try {
      const r = rig([], { lines: [], startGate: () => new Promise<void>(() => {}) });
      const c = r.graph.contacts[1]!;
      r.bridge.say(c, 'hello');
      await vi.advanceTimersByTimeAsync(11_000);
      expect(r.log).not.toContain(`msg:${c.handle}`);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(r.text[c.handle]).toBe('hello');
    } finally {
      vi.useRealTimers();
    }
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

  // The live stall: the voice outlasts the last token by more than 30 s. The voice's alive calls must keep the hold.
  const longVoice = () => {
    let first = true; // only the first voice is long; a nudge that follows the input is quick
    return (alive?: () => void) =>
      new Promise<void>((res) => {
        if (!first) return res();
        first = false;
        let n = 0;
        const t = setInterval(() => {
          alive?.();
          if (++n === 8) (clearInterval(t), res()); // 8 x 6 s = 48 s of sound
        }, 6_000);
      });
  };
  it('a voice that runs 48 s after the last token keeps the lock shut while it reports alive, then frees it', async () => {
    vi.useFakeTimers();
    try {
      const lock = new TurnLock({ warn: () => {} });
      const r = rig([['hi. ']], { lock, speakEnds: longVoice() });
      void r.bridge.onPlayerInput('hi torch042, i am here');
      await vi.advanceTimersByTimeAsync(45_000);
      expect(lock.busy).toBe(true);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(lock.busy).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
  it('an authored line that plays 48 s keeps its hold while it reports alive', async () => {
    vi.useFakeTimers();
    try {
      const lock = new TurnLock({ warn: () => {} });
      const r = rig([['x']], { lock, speakEnds: longVoice() });
      r.bridge.say(r.graph.contacts[0]!, 'a long authored line');
      await vi.advanceTimersByTimeAsync(45_000);
      expect(lock.busy).toBe(true);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(lock.busy).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
  it('Beat 1 voices both of its lines and the text shows with the voice', async () => {
    const lines: string[] = [];
    const r = rig([['x']], { lines });
    const run = r.bridge.runBeat1();
    await settle();
    await r.bridge.onPlayerInput('handle');
    await run;
    expect(lines.map((l) => l.split('|')[1])).toEqual([BEAT1_WHO, BEAT1_WAITING]);
    expect(lines.every((l) => l.startsWith(r.graph.contacts[0]!.voiceId + '|'))).toBe(true);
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
    for (let i = 0; i < 6; i++) await new Promise((res) => setTimeout(res, 0));
    expect(lock.busy).toBe(false);
    expect(r.text.torch042).toContain(FALLBACK_LINE); // read as a failed stream
    r.bridge.say(r.graph.contacts[1]!, 'later line');
    await settle();
    expect(r.log).toContain(`msg:${r.graph.contacts[1]!.handle}`); // not stuck in the queue
  });
});

const settle = async (n = 8) => {
  for (let i = 0; i < n; i++) await new Promise((res) => setTimeout(res, 0));
};

describe('Bridge nudge ladder', () => {
  // WAKEFIELD: F1 fax, F2 voicemail (chat), F3 archive. Two fragments out puts the next gate at G3.
  // The turn after F2 is the disappearance: the ally is cut off (that miss is the absence rung) and the watcher is next.
  const atG3 = async (opts: Parameters<typeof rig>[1] = {}) => {
    const r = rig([['a'], ['b'], ['this is a very long sentence the ally never gets to finish'], ['d'], ['e'], ['f']], opts);
    for (const t of ['hi torch042', '314', '971', 'still there?']) {
      await r.bridge.onPlayerInput(t);
      await settle(); // the authored where-to-look line holds the lock for a moment
    }
    return r;
  };

  it('rung 1 is absence: the cue shows, then goes, with no message and no model call', async () => {
    const r = rig([['a'], ['b']]);
    await r.bridge.onPlayerInput('hi torch042'); // F1
    await r.bridge.onPlayerInput('314'); // F2
    await r.bridge.onPlayerInput('971'); // F2 found
    r.core.state.contactStates.ally = { online: true, lastSeen: null, disappeared: false };
    await settle();
    // the cut-off beat is still ahead; skip it by marking it done so this turn is a plain miss
    r.core.state.shownFacts.push('beat:disappearance');
    const calls = r.cast.calls.length;
    const msgs = r.log.filter((l) => l.startsWith('msg:')).length;
    const from = r.log.length;
    await r.bridge.onPlayerInput('zzz');
    expect(r.cast.calls.length).toBe(calls);
    expect(r.log.slice(from)).toEqual(['typing:torch042', 'untyping:torch042']); // the cue, then gone
    expect(r.log.filter((l) => l.startsWith('msg:')).length).toBe(msgs);
  });

  it('rung 2 is one in-voice line from nudges.json, through say()', async () => {
    const r = await atG3();
    await r.bridge.onPlayerInput('zzz'); // the watcher is the speaker now; the cut-off turn was rung 1
    await settle();
    const line = nudge('watcher', 'G3', 2);
    expect(line).toEqual({ kind: 'line', text: expect.any(String) });
    expect(r.text.spectre).toContain((line as { text: string }).text);
    expect(r.spoken).toContain((line as { text: string }).text);
    expect(r.core.state.unlockedFragments).toEqual(['F1', 'F2']);
  });

  it('rung 3 delivers the real fragment through the authorised path', async () => {
    const r = await atG3();
    for (let i = 0; i < 2; i++) await r.bridge.onPlayerInput('zzz');
    expect(r.core.state.unlockedFragments).toEqual(['F1', 'F2', 'F3']);
    expect(r.log).toContain('deliver:F3');
    expect(r.cast.calls.at(-1)!.authorisedFragment?.id).toBe('F3');
  });

  it('a line the lock dropped does not count', async () => {
    const lock = new TurnLock();
    const r = await atG3({ lock });
    const hold = lock.enter('spectre');
    for (let i = 0; i < 5; i++) await r.bridge.onPlayerInput('zzz'); // all dropped
    hold();
    await r.bridge.onPlayerInput('zzz'); // the first real miss after the cut-off: rung 2, not the fragment
    await settle();
    expect(r.core.state.unlockedFragments).toEqual(['F1', 'F2']);
    expect(r.log).not.toContain('deliver:F3');
  });

  it('the first line is the greeting: no dead end at gate 1', async () => {
    const r = rig([['a']]);
    await r.bridge.onPlayerInput('what is going on');
    expect(r.core.state.unlockedFragments).toEqual(['F1']);
  });

  it('after each fragment lands the ally names where to look; the last also gets the dialer hint', async () => {
    const r = rig([['a'], ['b'], ['c']]);
    await r.bridge.onPlayerInput('hi torch042');
    await settle();
    expect(r.text.torch042).toContain(mediumLine('ally', 'fax')!);
    await r.bridge.onPlayerInput('314');
    await settle();
    expect(r.text.torch042).toContain(mediumLine('ally', 'voicemail')!);
    expect(r.text.torch042).not.toContain(dialerHint('ally')!);
    await r.bridge.onPlayerInput('971');
    await r.bridge.onPlayerInput('site');
    await settle();
    expect(r.core.state.unlockedFragments).toHaveLength(3);
    const all = r.core.state.contactStates.ally!.disappeared ? r.text.spectre! : r.text.torch042!;
    expect(all).toContain(mediumLine(r.core.activeContact()!.id as 'ally', 'archive')!);
    expect(all).toContain(dialerHint(r.core.activeContact()!.id as 'ally')!);
  });

  it('sayCloseLine: the voice says its line, voiced', async () => {
    const r = rig([]);
    r.bridge.sayCloseLine();
    await settle();
    expect(r.text['the-voice']).toBe(closeLine());
    expect(r.spoken).toContain(closeLine());
  });
});

describe('Bridge interruptions', () => {
  const streaming = () => {
    const gate = deferredP();
    const cast: CastEngine = {
      ready: async () => {},
      async *generate() {
        yield 'one. ';
        await gate.p;
        yield 'two.';
      },
      dispose() {},
    };
    return { cast, gate };
  };
  function deferredP() {
    let end!: () => void;
    const p = new Promise<void>((r) => (end = r));
    return { p, end };
  }

  it('is queued while the message streams, shown after endMessage, voiced after the model voice', async () => {
    const { cast, gate } = streaming();
    const lock = new TurnLock();
    const r = rig([], { cast, lock });
    const run = r.bridge.onPlayerInput('hi torch042');
    await settle();
    expect(r.bridge.onAttempt('torch042')).toBe(true);
    const line = pick('ally', 1)!;
    expect(r.text.torch042 ?? '').not.toContain(line); // not in the pane while tokens are still coming
    gate.end();
    await run;
    await settle();
    expect(r.log.indexOf('end:torch042')).toBeLessThan(r.log.indexOf('msg:torch042'));
    expect(r.text.torch042).toContain('one. two.'); // the message was not swallowed
    expect(r.spoken.indexOf('one. two.')).toBeLessThan(r.spoken.indexOf(line));
  });

  it('at most one per busy window; a new window gets the next line', async () => {
    const lock = new TurnLock();
    const r = rig([], { lock });
    const h = lock.enter('torch042');
    expect(r.bridge.onAttempt('torch042')).toBe(true);
    expect(r.bridge.onAttempt('torch042')).toBe(false);
    await settle();
    h();
    await settle(12); // the interruption's own hold ends: window over
    expect(lock.busy).toBe(false);
    const h2 = lock.enter('torch042');
    expect(r.bridge.onAttempt('torch042')).toBe(true);
    h2();
    await settle(12);
    expect(r.text.torch042).toContain(pick('ally', 1)!);
    expect(r.text.torch042).toContain(pick('ally', 2)!);
  });

  it('silence is the cap: after the last line nothing is said', async () => {
    const lock = new TurnLock();
    const r = rig([], { lock });
    for (let i = 0; i < 10; i++) {
      const h = lock.enter('spectre');
      expect(r.bridge.interrupt('watcher')).toBe(true);
      h();
      await settle(12);
    }
    const h = lock.enter('spectre');
    expect(r.bridge.interrupt('watcher')).toBe(false);
    h();
  });

  it('counters are per role: the watcher starts at line 1 after the ally spoke', async () => {
    const lock = new TurnLock();
    const r = rig([], { lock });
    let h = lock.enter('torch042');
    r.bridge.interrupt('ally');
    h();
    await settle(12);
    h = lock.enter('spectre');
    r.bridge.interrupt('watcher');
    h();
    await settle(12);
    expect(r.text.spectre).toBe(pick('watcher', 1));
  });

  it('none from a contact who is offline: the lock just holds in silence', async () => {
    const lock = new TurnLock();
    const r = rig([], { lock });
    r.core.state.contactStates.ally = { online: false, lastSeen: 'x', disappeared: true };
    const h = lock.enter('torch042');
    expect(r.bridge.onAttempt('torch042')).toBe(false);
    await settle();
    expect(r.text.torch042).toBeUndefined();
    expect(lock.busy).toBe(true);
    h();
  });

  it('stays in tier 1 during a scare beat', async () => {
    const lock = new TurnLock();
    const r = rig([], { lock });
    r.bridge.setScareBeat(true);
    for (let i = 1; i <= 6; i++) {
      const h = lock.enter('the-voice');
      r.bridge.interrupt('voice');
      h();
      await settle(12);
    }
    const tier1 = [1, 2, 3, 4].map((n) => pick('voice', n)!);
    for (const l of tier1) expect(r.text['the-voice']).toContain(l);
    expect(r.text['the-voice']).not.toContain(pick('voice', 5)!);
    r.bridge.setScareBeat(false);
  });

  it('the voice has its own counter and speaks although its dot is offline', async () => {
    const lock = new TurnLock();
    const r = rig([], { lock });
    const h = lock.enter('the-voice');
    expect(r.bridge.onAttempt('the-voice')).toBe(true);
    h();
    await settle(12);
    expect(r.text['the-voice']).toBe(pick('voice', 1));
  });

  it('without a busy lock there is nothing to interrupt', () => {
    const r = rig([], { lock: new TurnLock() });
    expect(r.bridge.onAttempt('torch042')).toBe(false);
  });

  it('voices after the current audio ends, never over it', async () => {
    const end = deferredP();
    const lock = new TurnLock();
    const r = rig([['one two three four five six']], { lock, speakEnds: () => end.p });
    const run = r.bridge.onPlayerInput('hi torch042');
    await settle();
    r.bridge.onAttempt('torch042');
    const line = pick('ally', 1)!;
    await settle(12);
    expect(r.spoken).not.toContain(line); // the model's voice has not ended
    end.end();
    await run;
    await settle(12);
    expect(r.spoken).toContain(line);
  });
});

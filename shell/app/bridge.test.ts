import { describe, expect, it, vi } from 'vitest';
import { generate } from '../../core/case/generator.js';
import { GameCore } from '../../core/contracts/index.js';
import { MockCastEngine } from '../../cast/mock.js';
import type { CastEngine, GenerateOpts } from '../../cast/harness.js';
import { newSave } from './session.js';
import { AUTHORED_FIRST, Bridge, BEAT1_WAITING, BEAT1_WHO, FALLBACK_LINE, VOICE_FIRST, type UiPort } from './bridge.js';
import { DENYLIST } from './denylist.js';
import { TurnLock } from './turn-lock.js';
import { askLine, closeLine, dialerHint, identityLine, isIdentityQuestion, mediumLine, nudge, partialIn } from './nudges.js';
import { pick } from './interrupts.js';
import { ackLine, floorLine } from '../../core/guided/lines.js';
import { digitsOf } from '../../core/parser/digits.js';
import { hasForeignGroup } from '../../core/filter/index.js';
import { buildPrompt } from '../../cast/generate.js';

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
    deliver: (f, o) => log.push(`deliver:${f.id}`, ...(o?.cue ? [`cue:${o.cue.kind}:${o.cue.itemId}`] : [])),
    acknowledge: (id, via) => log.push(`ack:${id}:${via}`),
    dialReady: () => log.push('dialReady'),
    offerOpen: (h, a) => log.push(`open:${h}:${a.kind}:${a.id}`),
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
    await r.bridge.scheduleNextContact({ ...r.graph.contacts[0]! }); // a turn with no fragment attached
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

  it('falls back to the in-fiction line, and never says the fragment value, when the model is too slow', async () => {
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
    expect(r.text.torch042).not.toMatch(/314|Group|back to front/); // the value stays in the document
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

  it('Beat 1: the first line is a real turn. "hello" reaches the core, delivers F1, and the model answers', async () => {
    const r = rig([['there you are.']]);
    const run = r.bridge.runBeat1();
    await settle(); // "who is this?" is voiced before the player may answer
    await r.bridge.onPlayerInput('hello');
    await run;
    await settle(); // the pointer and the ask are authored lines that follow
    expect(r.log).toContain('coldopen');
    expect(r.core.state.shownFacts).toContain('greeting'); // the line reached core.submit (it was not eaten as a handle)
    expect(r.core.state.unlockedFragments).toEqual(['F1']);
    expect(r.log).toContain('deliver:F1');
    expect(r.cast.calls).toHaveLength(1);
    expect(r.cast.calls[0]!.conversationHistory[0]).toEqual({ role: 'player', content: 'hello' });
    expect(r.text.torch042).toBe(BEAT1_WHO + 'there you are.' + mediumLine('ally', 'fax') + askLine('ally'));
    expect(r.core.state.currentBeat).toBeGreaterThanOrEqual(2);
  });

  it('Beat 1: "who are you?" gets the authored identity line (no model), and F1 still lands', async () => {
    const r = rig([['never used']]);
    const run = r.bridge.runBeat1();
    await settle();
    await r.bridge.onPlayerInput('who are you?');
    await run;
    await settle();
    expect(r.cast.calls).toHaveLength(0);
    expect(r.text.torch042).toBe(BEAT1_WHO + identityLine() + mediumLine('ally', 'fax') + askLine('ally'));
    expect(r.core.state.unlockedFragments).toEqual(['F1']);
    expect(identityLine()).not.toMatch(/we've been waiting/);
  });

  it('isIdentityQuestion tells who-are-you from a greeting', () => {
    for (const t of ['who are you?', 'who is this', 'what is your name', "who's there"]) expect(isIdentityQuestion(t), t).toBe(true);
    for (const t of ['hello', 'hi torch042', 'is anyone here?', 'where is the fax']) expect(isIdentityQuestion(t), t).toBe(false);
  });

  it('a refused permission gets its bluff once and nothing else happens', async () => {
    const r = rig([]);
    r.bridge.bluff('camera', r.graph.contacts[3]!);
    r.bridge.bluff('camera', r.graph.contacts[3]!);
    await settle();
    expect(r.log.filter((l) => l.startsWith('msg:'))).toHaveLength(1);
    expect(r.core.state.unlockedFragments).toEqual([]);
  });

  it('R3: a greeting typed while the opener is still playing is kept as the first turn; later early lines are dropped', async () => {
    const r = rig([['x']]);
    const run = r.bridge.runBeat1();
    await r.bridge.onPlayerInput('hi torch042'); // typed in the first seconds, before the waiter exists
    await r.bridge.onPlayerInput('hello');
    expect(r.cast.calls).toHaveLength(0); // nothing reaches the core until Beat 1 takes the line
    await run;
    expect(r.core.state.shownFacts).toContain('greeting');
    expect(r.core.state.unlockedFragments).toEqual(['F1']); // the early greeting counted: the fax comes with the first reply
    expect(r.cast.calls[0]!.conversationHistory[0]).toEqual({ role: 'player', content: 'hi torch042' });
    expect(r.cast.calls[0]!.conversationHistory.some((m) => m.content === 'hello')).toBe(false);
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

  it('the box shuts from the moment input is accepted and opens when the TEXT is complete; the voice plays on with the mic shut', async () => {
    const d = deferred();
    const lock = new TurnLock();
    const r = rig([['hi. ', 'there.'], ['second.']], { lock, speakEnds: () => d.p });
    const run = r.bridge.onPlayerInput('hi torch042, i am here');
    expect(lock.busy).toBe(true); // before any model work
    expect(r.log[0]).toBe('typing:torch042'); // the cue is up from accept
    await run; // every token is shown
    expect(r.log).toContain('end:torch042');
    expect(lock.busy).toBe(false); // the box is open: the text is complete...
    expect(lock.voicing).toBe(true); // ...and the voice has not ended: the mic stays shut
    const typings = r.log.filter((l) => l === 'typing:torch042').length;
    await r.bridge.onPlayerInput('anyone there'); // a typed line is taken while the voice plays on (not dropped as locked)
    expect(r.log.filter((l) => l === 'typing:torch042').length).toBeGreaterThan(typings);
    d.end();
    for (let i = 0; i < 8; i++) await tick(); // the scripted "check the fax" line plays out too
    expect(lock.busy).toBe(false);
    expect(lock.voicing).toBe(false);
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
    await settle();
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
    const r = rig([['wait for me. ']], { lock: new TurnLock(), speakEnds: () => end.p });
    void r.bridge.onPlayerInput('hi torch042, i am here');
    await settle();
    expect(r.text.torch042).toBe('wait for me. '); // the model voice is playing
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

  it('say and bluff keep the mic shut until their voice ends; the box opens when the text shows', async () => {
    const d = deferred();
    const lock = new TurnLock();
    const r = rig([['x']], { lock, speakEnds: () => d.p });
    r.bridge.say(r.graph.contacts[0]!, 'line one');
    r.bridge.say(r.graph.contacts[0]!, 'line two');
    await tick();
    await tick();
    expect(lock.busy).toBe(false); // line one is on screen; line two waits for its own turn without holding the box
    expect(lock.voicing).toBe(true);
    d.end();
    for (let i = 0; i < 6; i++) await tick();
    expect(lock.busy).toBe(false);
    expect(lock.voicing).toBe(false);
    expect(r.text.torch042).toBe('line oneline two');
  });

  it('a voice that never ends never strands typed play: the box is open once the text is complete, the mic opens at 20 s', async () => {
    vi.useFakeTimers();
    try {
      const lock = new TurnLock({ warn: () => {} });
      let first = true; // only the first voice is stuck; the lines behind it play normally
      const r = rig([['hi. '], ['again.']], { lock, speakEnds: () => (first ? ((first = false), new Promise<void>(() => {})) : Promise.resolve()) });
      let done = false;
      void r.bridge.onPlayerInput('hi torch042, i am here').then(() => (done = true));
      await vi.advanceTimersByTimeAsync(100);
      expect(done).toBe(true); // the turn does not wait for the voice
      expect(lock.busy).toBe(false);
      expect(lock.voicing).toBe(true);
      await vi.advanceTimersByTimeAsync(21_000);
      expect(lock.voicing).toBe(false); // the voice-only hold has its own short cap
      const typed = r.bridge.onPlayerInput('the fax says three one four'); // typed play goes on after a stuck voice
      await vi.advanceTimersByTimeAsync(25_000);
      await typed;
      expect(r.core.found('F1')).toBe(true); // the report was taken and acknowledged, not stranded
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
  it('a voice that runs 48 s after the last token keeps only the mic shut, and for 20 s at most', async () => {
    vi.useFakeTimers();
    try {
      const lock = new TurnLock({ warn: () => {} });
      const r = rig([['hi. ']], { lock, speakEnds: longVoice() });
      void r.bridge.onPlayerInput('hi torch042, i am here');
      await vi.advanceTimersByTimeAsync(15_000);
      expect(lock.busy).toBe(false);
      expect(lock.voicing).toBe(true);
      await vi.advanceTimersByTimeAsync(6_000);
      expect(lock.voicing).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
  it('an authored line that plays 48 s opens the box when its text shows and the mic after 20 s', async () => {
    vi.useFakeTimers();
    try {
      const lock = new TurnLock({ warn: () => {} });
      const r = rig([['x']], { lock, speakEnds: longVoice() });
      r.bridge.say(r.graph.contacts[0]!, 'a long authored line');
      await vi.advanceTimersByTimeAsync(15_000);
      expect(lock.busy).toBe(false);
      expect(lock.voicing).toBe(true);
      await vi.advanceTimersByTimeAsync(6_000);
      expect(lock.voicing).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
  it('Beat 1 voices its question, then the pointer and the ask; the text shows with the voice', async () => {
    const lines: string[] = [];
    const r = rig([['x']], { lines });
    const run = r.bridge.runBeat1();
    await settle();
    await r.bridge.onPlayerInput('handle');
    await run;
    await settle();
    expect(lines.map((l) => l.split('|')[1])).toEqual([BEAT1_WHO, mediumLine('ally', 'fax'), askLine('ally')]);
    expect(lines.every((l) => l.startsWith(r.graph.contacts[0]!.voiceId + '|'))).toBe(true);
  });

  it('four queued 10 s lines show one after another, and the mic stays shut until the last voice ends', async () => {
    vi.useFakeTimers();
    try {
      const lock = new TurnLock({ warn: () => {} });
      const r = rig([['x']], { lock, speakEnds: () => new Promise<void>((res) => setTimeout(res, 10_000)) });
      for (let i = 0; i < 4; i++) r.bridge.say(r.graph.contacts[0]!, `line ${i}`);
      await vi.advanceTimersByTimeAsync(35_000);
      expect(r.text.torch042).toBe('line 0line 1line 2line 3');
      expect(lock.voicing).toBe(true); // the last voice is still playing
      await vi.advanceTimersByTimeAsync(6_000);
      expect(lock.voicing).toBe(false);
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

  it('after each fragment lands the contact names where to look; the dialer hint waits for the third finding', async () => {
    const r = rig([['a'], ['b'], ['c'], ['d'], ['e'], ['f']]);
    await r.bridge.onPlayerInput('hi torch042');
    await settle();
    expect(r.text.torch042).toContain(mediumLine('ally', 'fax')!);
    await r.bridge.onPlayerInput('314');
    await settle();
    expect(r.text.torch042).toContain(mediumLine('ally', 'voicemail')!);
    await r.bridge.onPlayerInput('971');
    await r.bridge.onPlayerInput('site');
    await settle();
    expect(r.core.state.unlockedFragments).toHaveLength(3);
    const speaker = r.core.activeContact()!;
    const all = r.text[speaker.handle]!;
    expect(all).toContain(mediumLine(speaker.id as 'ally', 'archive')!);
    expect(all).not.toContain(dialerHint(speaker.id as 'ally')!); // delivered is not found: the dialer line waits
    await r.bridge.onPlayerInput('086');
    await settle();
    expect(r.text[speaker.handle]).toContain(dialerHint(speaker.id as 'ally')!);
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


// The guided path (slice S2): found is not delivered, the contact acknowledges once, the model never carries a group.
describe('Bridge guided path', () => {
  const reportsAll = async (r: ReturnType<typeof rig>) => {
    for (const t of ['hi torch042', 'the fax says three one four', 'she says nine seven one', 'where is the case file kept?', 'zero eight six']) {
      await r.bridge.onPlayerInput(t);
      await settle();
    }
  };

  it('delivery carries a cue (kind and item), not the dialer: the dialer waits for acknowledge', async () => {
    const r = rig([['a']]);
    await r.bridge.onPlayerInput('hi torch042');
    await settle();
    expect(r.log).toContain('deliver:F1');
    expect(r.log).toContain('cue:fax:frag-F1');
    expect(r.log.some((l) => l.startsWith('ack:'))).toBe(false);
  });

  it('a report is acknowledged once, by an authored digit-free line, and the dialer updates once', async () => {
    const r = rig([['a'], ['b'], ['c'], ['d']]);
    await r.bridge.onPlayerInput('hi torch042');
    await settle();
    await r.bridge.onPlayerInput('the fax says three one four');
    await settle();
    expect(r.log.filter((l) => l.startsWith('ack:'))).toEqual(['ack:F1:report']);
    expect(r.text.torch042).toContain(ackLine('ally'));
    expect(ackLine('ally')).not.toMatch(/\d/);
    const msgs = r.log.length;
    await r.bridge.onPlayerInput('three one four'); // the same group again, at the next lead: nothing is acknowledged twice
    await settle();
    expect(r.log.filter((l) => l.startsWith('ack:'))).toEqual(['ack:F1:report']);
    expect(r.log.length).toBeGreaterThan(msgs - 1);
  });

  it('the acknowledgement comes before the next item arrives', async () => {
    const r = rig([['a'], ['b']]);
    await r.bridge.onPlayerInput('hi torch042');
    await r.bridge.onPlayerInput('314');
    await settle();
    expect(r.log.indexOf('ack:F1:report')).toBeLessThan(r.log.indexOf('deliver:F2'));
  });

  it('a partial guess keeps the lead open and names where to look again, without the answer', async () => {
    const r = rig([['a']]);
    await r.bridge.onPlayerInput('hi torch042');
    await settle();
    await r.bridge.onPlayerInput('it is some kind of ledger');
    await settle();
    expect(r.core.found('F1')).toBe(false);
    expect(r.text.torch042).toContain(partialIn('ally', 'fax')!);
    expect(partialIn('ally', 'fax')).not.toMatch(/\d|group/);
    expect(r.log.some((l) => l.startsWith('ack:'))).toBe(false);
    expect(r.cast.calls).toHaveLength(1); // authored, no model call
  });

  it('the floor accepts a lead after five unaccepted turns, with the flat line once', async () => {
    const r = rig([['a'], ['b'], ['c']]);
    await r.bridge.onPlayerInput('hi torch042');
    await settle();
    for (let i = 0; i < 5; i++) {
      await r.bridge.onPlayerInput('zzz');
      await settle();
    }
    expect(r.log).toContain('ack:F1:floor');
    expect(r.text.torch042).toContain(floorLine('ally'));
  });

  it('the third finding says the dialer line and opens the dialer once', async () => {
    const r = rig([['a'], ['b'], ['c'], ['d'], ['e'], ['f']]);
    await reportsAll(r);
    expect(r.log.filter((l) => l === 'dialReady')).toHaveLength(1);
    expect(r.log.filter((l) => l.startsWith('ack:'))).toEqual(['ack:F1:report', 'ack:F2:report', 'ack:F3:report']);
    const speaker = r.core.activeContact()!;
    expect(r.text[speaker.handle]).toContain(dialerHint(speaker.id as 'ally')!);
  });

  it('a chip is offered under the pointer line, for the fax and for the voicemail', async () => {
    const r = rig([['a'], ['b']]);
    await r.bridge.onPlayerInput('hi torch042');
    await r.bridge.onPlayerInput('314');
    await settle();
    expect(r.log).toContain('open:torch042:fax:frag-F1');
    expect(r.log).toContain('open:torch042:mail:frag-F2-voicemail');
  });

  it('no chat line ever holds a group of the case, in a full run with a model that tries to say one', async () => {
    const r = rig([['the fax has group 314 on it.'], ['she said nine seven one.'], ['it says 0 8 6, love.'], ['x'], ['y'], ['z']]);
    await reportsAll(r);
    const groups = r.graph.relayCode.split('-');
    for (const [handle, t] of Object.entries(r.text)) {
      for (const g of groups) {
        expect(digitsOf(t), `${handle}: ${t}`).not.toContain(g);
        expect(t, `${handle}: ${t}`).not.toContain(g);
      }
      expect(hasForeignGroup(t, []), `${handle}: ${t}`).toBe(false);
    }
    expect(Object.keys(r.text).length).toBeGreaterThan(0);
  });

  it('an invented group is dropped: the first words of a line, or the rest of it', async () => {
    const r = rig([['3 1 9 is the one. ']]);
    await r.bridge.onPlayerInput('hi torch042');
    await settle();
    expect(r.text.torch042).toContain(FALLBACK_LINE); // nothing was shown: the in-fiction line stands in
    expect(hasForeignGroup(r.text.torch042!, [])).toBe(false);
    const r2 = rig([['hold on. it is 3 1 9 and more words after it that are never shown']]);
    await r2.bridge.onPlayerInput('hi torch042');
    await settle();
    expect(r2.text.torch042).toContain('hold on.');
    expect(r2.text.torch042).not.toMatch(/9|and more/);
  });

  it('the model is told the cue and never the value (the fragment stays authorised, the group stays in the document)', async () => {
    const r = rig([['ok.']]);
    await r.bridge.onPlayerInput('hi torch042');
    const f = r.cast.calls[0]!.authorisedFragment!;
    expect(f.cue).toBeTruthy();
    const prompt = buildPrompt(r.cast.calls[0]!);
    expect(prompt).toContain(f.cue!);
    expect(prompt).not.toContain('314');
  });

  it('the line is answered by the contact it was sent to when that contact is online', async () => {
    const r = rig([['from the watcher.']]);
    await r.bridge.onPlayerInput('hello', 'spectre');
    await settle();
    expect(r.text.spectre).toContain('from the watcher.');
    expect(r.text.torch042).toBeUndefined();
    const r2 = rig([['from the ally.']]);
    await r2.bridge.onPlayerInput('hello', 'm0xie'); // offline: the active contact answers
    expect(r2.text.torch042).toContain('from the ally.');
  });

  it('the typing cue sits on the thread of the contact who really answers', async () => {
    const r = rig([['from the watcher.']], { lock: new TurnLock() });
    await r.bridge.onPlayerInput('hello', 'spectre');
    expect(r.log[0]).toBe('typing:spectre'); // the first cue, raised with the lock
    expect(r.log).not.toContain('typing:torch042');
  });

  it('a line typed to the voice gets one plain system line, no model call and no progress', async () => {
    const r = rig([['must not be used.']]);
    const said: string[] = [];
    (r.bridge as unknown as { d: { ui: UiPort } }).d.ui.notify = (t) => said.push(t);
    const voice = r.graph.contacts.find((c) => c.id === 'voice')!;
    await r.bridge.onPlayerInput('hello? anyone', voice.handle);
    expect(said).toEqual(['the line is quiet. close the case, or stay.']);
    expect(r.cast.calls.length).toBe(0);
    expect(r.core.state.unlockedFragments).toEqual([]);
    expect(said[0]).not.toMatch(/\d/);
  });

  it('a line typed to the voice after the case is closed gets no close prompt', async () => {
    const r = rig([['must not be used.']]);
    const said: string[] = [];
    (r.bridge as unknown as { d: { ui: UiPort } }).d.ui.notify = (t) => said.push(t);
    const voice = r.graph.contacts.find((c) => c.id === 'voice')!;
    for (const e of ['escape', 'long-night'] as const) {
      r.core.setEnding(e);
      await r.bridge.onPlayerInput('hello? anyone', voice.handle);
    }
    expect(said).toEqual(['the line is quiet. the case is closed.', 'the line is quiet. the case is closed.']);
    expect(said.join(' ')).not.toMatch(/close the|stay|\d/i);
  });

  it('Enter during a voice (box open, mic shut) fires one interruption per window; a new window fires the next', async () => {
    const lock = new TurnLock();
    const r = rig([], { lock });
    const v = lock.enterVoice('torch042');
    expect(r.bridge.onAttempt('torch042')).toBe(true);
    expect(r.bridge.onAttempt('torch042')).toBe(false);
    v();
    await settle();
    const v2 = lock.enterVoice('torch042');
    expect(r.bridge.onAttempt('torch042')).toBe(true);
    v2();
  });

  it('reveal: every line shows within the cap with a silent voice', async () => {
    const r = rig([], { lines: [] });
    const voice = r.graph.contacts[3]!;
    await r.bridge.reveal(voice, ['one line.', 'two line.', 'three line.'], 0);
    expect(r.text['the-voice']).toBe('one line.two line.three line.');
  });

  it('reveal: a voice that rejects still shows every line at once', async () => {
    const r = rig([]);
    (r.bridge as unknown as { d: { tts: { speak: () => Promise<void> } } }).d.tts.speak = () => Promise.reject(new Error('no audio'));
    await r.bridge.reveal(r.graph.contacts[3]!, ['a line.', 'b line.'], 0);
    expect(r.text['the-voice']).toBe('a line.b line.');
  });

  it('reveal: a voice that never resolves or starts shows each line after the short cap, not 12 s', async () => {
    vi.useFakeTimers();
    try {
      const r = rig([], { startGate: () => new Promise<void>(() => {}) });
      let done = false;
      void r.bridge.reveal(r.graph.contacts[3]!, ['a line.', 'b line.', 'c line.'], 0).then(() => (done = true)); // the rig has no gap sleep
      await vi.advanceTimersByTimeAsync(1_600);
      expect(r.text['the-voice']).toBe('a line.');
      await vi.advanceTimersByTimeAsync(1_600);
      expect(r.text['the-voice']).toBe('a line.b line.');
      await vi.advanceTimersByTimeAsync(1_600);
      expect(r.text['the-voice']).toBe('a line.b line.c line.');
      expect(done).toBe(true); // resolves when the last line is shown
    } finally {
      vi.useRealTimers();
    }
  });
});

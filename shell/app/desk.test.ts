// Episode 2 slice W3a: case selection and save, the Night Desk final act in the bridge, case-aware content.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generate } from '../../core/case/generator.js';
import { GameCore } from '../../core/contracts/index.js';
import { MockCastEngine } from '../../cast/mock.js';
import { DONE_KEY, nextCaseUnlocked, readDone } from '../../core/save/storage.js';
import { chooseStart, closeCase, CLOSED_KEY, newSave, persist, SAVE_KEY, startCase } from './session.js';
import { AUTO_ANSWER_MS, Bridge, DESK_OPENING, type UiPort } from './bridge.js';
import { DENYLIST } from './denylist.js';
import { ringSpanS } from '../audio/desk-ring.js';
import { headerHop } from './signals.js';
import { parseMail, seat2Mail } from './artefact-mail.js';
import { cardBundle, cardFor, CARDS, NIGHT_DESK_CARDS } from './cards.js';
import { endingsFor, ESCAPE, LONG_NIGHT } from './endings.js';
import { pick } from './interrupts.js';
import { mediumLine, nudge } from './nudges.js';
import { archiveUrlFor, faxFor, mediumOf, readback, revealLinesFor } from './script.js';
import { revealThreadFor, FAX_F1, FAX_F1_ND } from './artefacts.js';
import { voicemailEmailFor, voicemailFor } from './voicemail.js';
import { fixedLines } from './audio-lines.js';
import { packManifestFor } from '../../cast/audio-pack.js';
import finalAct from '../../core/case/seeds/night-desk/final-act.json' with { type: 'json' };

beforeEach(() => localStorage.clear());

describe('startCase: which case a new session plays', () => {
  it('?case=night-desk and ?case=2 select episode 2; anything else is Wakefield', () => {
    expect(startCase('?case=night-desk')).toBe('night-desk');
    expect(startCase('?case=2')).toBe('night-desk');
    expect(startCase('?case=1')).toBe('wakefield');
    expect(startCase('?case=nope')).toBe('wakefield');
    expect(startCase('')).toBe('wakefield');
    expect(startCase('?seed=5')).toBe('wakefield');
  });
});

describe('chooseStart and closeCase (spec section 11)', () => {
  it('a closed Wakefield marker in the old shape unlocks the next case', () => {
    localStorage.setItem(CLOSED_KEY, '{"seed":0}');
    expect(nextCaseUnlocked(localStorage)).toBe(true);
  });

  it('a closed Wakefield marker in the new shape unlocks it after the load (the load records it in done)', () => {
    localStorage.setItem(CLOSED_KEY, '{"seed":0,"caseId":"wakefield"}');
    expect(nextCaseUnlocked(localStorage)).toBe(false); // the premise: without the load it does not
    expect(chooseStart(0, 'wakefield', localStorage).kind).toBe('long-night'); // the marker stays: Long Night still resumes
    expect(nextCaseUnlocked(localStorage)).toBe(true);
    expect(localStorage.getItem(CLOSED_KEY)).not.toBeNull();
  });

  it('starting episode 2 migrates a closed Wakefield marker into done, clears it, and starts the desk', () => {
    localStorage.setItem(CLOSED_KEY, '{"seed":0}');
    const s = chooseStart(0, 'night-desk', localStorage);
    expect(s.kind).toBe('new');
    expect(s.graph.caseId).toBe('night-desk');
    expect(s.state.caseId).toBe('night-desk');
    expect(readDone(localStorage)).toEqual(['wakefield']);
    expect(localStorage.getItem(CLOSED_KEY)).toBeNull();
  });

  it('an open Wakefield save wins over ?case=2 and sets the notice; nothing is overwritten', () => {
    persist(newSave(generate(0)));
    const before = localStorage.getItem(SAVE_KEY);
    const s = chooseStart(0, 'night-desk', localStorage);
    expect(s.kind).toBe('resume');
    expect(s.kind === 'resume' && s.notice).toBe('wakefield-open');
    expect(s.graph.caseId).toBeUndefined();
    expect(localStorage.getItem(SAVE_KEY)).toBe(before);
  });

  it('an open night-desk save resumes in its own case, with no notice', () => {
    persist(newSave(generate(0, 'night-desk')));
    const s = chooseStart(0, 'wakefield', localStorage);
    expect(s.kind).toBe('resume');
    expect(s.graph.caseId).toBe('night-desk');
    expect(s.kind === 'resume' && s.notice).toBeUndefined();
  });

  it('closing episode 2 writes the caseId and adds night-desk to done; closing Wakefield keeps the old shape', async () => {
    await closeCase(0, { caseId: 'night-desk' });
    expect(JSON.parse(localStorage.getItem(CLOSED_KEY)!)).toEqual({ seed: 0, caseId: 'night-desk' });
    expect(readDone(localStorage)).toEqual(['night-desk']);
    localStorage.clear();
    await closeCase(0);
    expect(localStorage.getItem(CLOSED_KEY)).toBe('{"seed":0}');
    expect(JSON.parse(localStorage.getItem(DONE_KEY)!)).toEqual(['wakefield']);
  });

  it('Long Night resumes the case the marker names', () => {
    localStorage.setItem(CLOSED_KEY, '{"seed":0,"caseId":"night-desk"}');
    const s = chooseStart(0, 'wakefield', localStorage);
    expect(s.kind).toBe('long-night');
    expect(s.graph.caseId).toBe('night-desk');
    expect(s.state.endingReached).toBe('long-night');
  });

  it('an unknown caseId in the marker is no marker: a new case starts', () => {
    localStorage.setItem(CLOSED_KEY, '{"seed":0,"caseId":"nope"}');
    expect(chooseStart(0, 'wakefield', localStorage).kind).toBe('new');
  });

  it('the old call shape chooseStart(seed, store) still plays Wakefield', () => {
    expect(chooseStart(0, localStorage).graph.caseId).toBeUndefined();
  });
});

describe('the header hop (spec Beat 4)', () => {
  it('uses the time and zone from the signals, 24-hour, with the fixed 2001 date', () => {
    expect(headerHop({ localTime: '1:19 AM', timezone: 'Asia/Kolkata' })).toBe('Received: from seat-2 by desk; Thu, 13 Dec 2001 01:19 (Asia/Kolkata)');
    expect(headerHop({ localTime: '11:05 PM', timezone: 'UTC' })).toContain('23:05 (UTC)');
    expect(headerHop({ localTime: '12:30 AM', timezone: 'UTC' })).toContain('00:30');
  });
  it('invents a stable time from the browser seed when the value is missing, and says UTC', () => {
    const mem = new Map<string, string>([['thehum:signal-seed', '42']]);
    const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const a = headerHop({}, st);
    expect(a).toMatch(/^Received: from seat-2 by desk; Thu, 13 Dec 2001 \d\d:\d\d \(UTC\)$/);
    expect(headerHop({ localTime: 'garbage' }, st)).toBe(a);
  });
  it('the mail loader appends the hop as the last header line; the static headers come from the file', async () => {
    const text = readFileSync('public/artefacts/night-desk/emails/seat2-shift-swap.txt', 'utf8');
    const fetchFn = (async () => new Response(text)) as unknown as typeof fetch;
    const m = await seat2Mail('Received: from seat-2 by desk; HOP', fetchFn);
    expect(m!.id).toBe('frag-F4');
    expect(m!.headers).toContain('X-Desk-Ext: 158');
    expect(m!.headers!.at(-1)).toBe('Received: from seat-2 by desk; HOP');
    expect(m!.body).toContain('ext 305');
  });
  it('parseMail still reads a Wakefield mail (no extra headers) exactly as before', () => {
    const m = parseMail('From: a@b\nSubject: s\n\nbody text', 'id', '1 PM')!;
    expect(m).toEqual({ id: 'id', from: 'a@b', date: '1 PM', subject: 's', body: 'body text', unread: true });
  });
});

describe('case-aware content', () => {
  it('Wakefield text is unchanged, the Night Desk has its own (the voice card exists in both)', () => {
    expect(Object.keys(CARDS).sort()).toEqual(['m0xie', 'spectre', 'the-voice', 'torch042']);
    expect(Object.keys(NIGHT_DESK_CARDS).sort()).toEqual(['lowtide', 'tally', 'the-voice', 'wren19']);
    expect(cardBundle('night-desk')).toBe(NIGHT_DESK_CARDS);
    expect(cardBundle()).toBe(CARDS);
    const g = generate(0, 'night-desk');
    for (const c of g.contacts) expect(cardFor(c, cardBundle(g.caseId))).toBe(NIGHT_DESK_CARDS[c.handle]!.trim());
    expect(NIGHT_DESK_CARDS['the-voice']).not.toBe(CARDS['the-voice']);
  });
  it('endings: both cases, each from its own folder', () => {
    expect(ESCAPE).toEqual(endingsFor().escape);
    expect(LONG_NIGHT).toBe(endingsFor('wakefield').longNight);
    const nd = endingsFor('night-desk');
    expect(nd.longNight).toBe(readFileSync('core/case/seeds/night-desk/endings/long-night.txt', 'utf8').trim().replace(/\s*\n+\s*/g, ' '));
    expect(nd.escape.held.length).toBeGreaterThan(0);
    expect(nd.longNight).not.toBe(LONG_NIGHT);
  });
  it('interrupts and nudges pick the case file; the default stays Wakefield', () => {
    expect(pick('ally', 1)).toBeTruthy();
    expect(pick('ally', 1, false, 'night-desk')).toBe('i am talking. sorry.');
    expect(pick('ally', 1)).not.toBe(pick('ally', 1, false, 'night-desk'));
    expect(nudge('ally', 'G4', 2, 'night-desk')).toEqual({ kind: 'line', text: "there's a message in the inbox. read the top of it." });
    expect(mediumLine('ally', 'fax', 'night-desk')).toBe('have a look at the fax. go on.');
  });
  it('artefacts follow the caseId, because the Night Desk is also seed 0', () => {
    const wf = generate(0);
    const nd = generate(0, 'night-desk');
    expect(faxFor(wf.fragments[0]!, 0).imageSrc).toBe(FAX_F1);
    expect(faxFor(nd.fragments[0]!, 0, 'night-desk').imageSrc).toBe(FAX_F1_ND);
    expect(archiveUrlFor(nd.fragments[2]!, 0, 'night-desk')).toBe('http://archive.thehum.invalid/night-desk/desk-rota.html');
    expect(revealThreadFor(0)).toContain('/wakefield/');
    expect(revealThreadFor(0, 'night-desk')).toContain('/night-desk/');
    expect(voicemailFor(0, nd.fragments[1]!, 'night-desk')).toBe('/artefacts/night-desk/voicemail-f2.mp3');
    expect(voicemailFor(0, wf.fragments[1]!)).toBe('/artefacts/wakefield/voicemail-f2.mp3');
    expect(voicemailFor(0, nd.fragments[1]!)).toBe('/artefacts/wakefield/voicemail-f2.mp3'); // no caseId means Wakefield
    expect(mediumOf(nd, nd.fragments[1]!)).toBe('voicemail');
    expect(mediumOf(nd, nd.fragments[3]!)).toBe('mail');
    expect(mediumOf(nd, nd.fragments[0]!)).toBe('fax');
    expect(mediumOf(nd, nd.fragments[2]!)).toBe('archive');
  });
  it('the voicemail transcript in the inbox row is the words of the transcript file', () => {
    const file = readFileSync('public/artefacts/night-desk/emails/desk-machine-transcript.txt', 'utf8');
    const words = (t: string): string => t.replace(/\s+/g, ' ').trim();
    const body = voicemailEmailFor('night-desk').transcript ?? '';
    for (const part of file.split('\n\n').slice(2)) expect(words(body)).toContain(words(part));
  });
  it('the Night Desk readback is plain, the reveal has four lines', () => {
    expect(readback('620-158-403-977', 'night-desk')).toBe('six two zero... one five eight... four zero three... nine seven seven.');
    expect(readback('086-971-314')).toContain("you're the one who called");
    expect(revealLinesFor('night-desk')).toHaveLength(4);
    expect(revealLinesFor()).toHaveLength(3);
  });
  it('the audio pack holds 113 Night Desk lines, each in its role voice, and Wakefield is unchanged', () => {
    const nd = fixedLines(endingsFor('night-desk').longNight, 'night-desk');
    expect(nd).toHaveLength(113);
    const voices = Object.fromEntries(nd.map((l) => [l.role, l.voiceId]));
    expect(voices).toEqual({ ally: 'bm_george', watcher: 'am_onyx', gone: 'af_nova', voice: 'af_sky' });
    expect(nd.some((l) => l.text === 'desk. go ahead.' && l.role === 'voice')).toBe(true);
    expect(fixedLines('x')).toHaveLength(fixedLines('x', 'wakefield').length);
    expect(packManifestFor('night-desk')).toBe('audio-pack-night-desk.json');
    expect(packManifestFor()).toBe('audio-pack.json');
  });
});

// ---------------------------------------------------------------------------------------------
function deskRig(opts: { hold?: number[]; script?: string[][] } = {}) {
  const graph = generate(0, 'night-desk');
  const core = new GameCore(graph, newSave(graph), undefined, DENYLIST);
  const cast = new MockCastEngine(opts.script ?? [['check the phone']]);
  const log: string[] = [];
  const lines: string[] = [];
  const live: string[] = [];
  const held = new Map<number, () => void>();
  const ring = { play: vi.fn((n: number) => void log.push(`ring:${n}`)), stop: vi.fn(() => void log.push('ring:stop')) };
  const ui: UiPort = {
    showTyping: (h) => log.push(`typing:${h}`),
    hideTyping: (h) => log.push(`untyping:${h}`),
    appendToken: () => {},
    endMessage: () => {},
    addMessage: (m) => log.push(`msg:${m.handle}:${m.text}`),
    setPresence: (h, on) => log.push(`presence:${h}:${on}`),
    deliver: (f) => log.push(`deliver:${f.id}`),
    deliverColdOpen: () => {},
    dialReady: () => log.push('dialReady'),
    desk: (e) => log.push(`desk:${e.type}${'phase' in e ? ':' + e.phase : ''}`),
    deskStatus: (t) => log.push(`status:${t}`),
    requestDesk: () => log.push('requestDesk'),
    ringBack: { incoming: () => log.push('incoming'), stopIncoming: () => log.push('stopIncoming') },
    openRevealThread: () => log.push('openReveal'),
    offerClose: () => log.push('offerClose'),
  };
  const bridge = new Bridge({
    graph,
    core,
    cast,
    tts: {
      speak: async (v, s, onStart) => {
        let all = '';
        for await (const t of s) all += t;
        live.push(`${v}|${all}`);
        onStart?.();
      },
      speakLine: async (v, t, onStart) => {
        lines.push(`${v}|${t}`);
        onStart?.();
      },
    },
    ui,
    denylist: DENYLIST,
    loadCard: async (c) => `card:${c.handle}`,
    onSave: () => {},
    // A sleep named in `hold` waits until the test releases it; every other sleep is instant.
    sleep: (ms) => (opts.hold?.includes(ms) ? new Promise<void>((r) => held.set(ms, r)) : Promise.resolve()),
    ring,
  });
  const run = (): Promise<void> => (bridge as unknown as { finalActRun(): Promise<void> }).finalActRun();
  return { graph, core, cast, bridge, log, lines, live, held, ring, run, ui };
}

const RING_WAIT = Math.round(ringSpanS(3) * 1000) + AUTO_ANSWER_MS;
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const said = (key: keyof typeof finalAct): string => finalAct[key].text;

describe('Night Desk final act (bridge)', () => {
  it('FA1 to FA4: the handover, the roll call, the silence, one line; presence is a protocol event; no live TTS', async () => {
    const r = deskRig();
    await r.run();
    const a = r.graph.contacts;
    expect(r.lines).toEqual([
      `bm_george|${said('fa1.handover')}`,
      `am_onyx|${said('fa2.count1')}`,
      `am_onyx|${said('fa2.count2')}`,
      `af_nova|${said('fa4.still')}`,
    ]);
    expect(r.live).toEqual([]); // the echo is the only live line, and it needs a typed line
    expect(r.log.filter((l) => l.startsWith('presence:'))).toEqual([`presence:${a[0]!.handle}:false`, `presence:${a[1]!.handle}:false`, `presence:${a[2]!.handle}:true`]);
    expect(r.log.filter((l) => l.startsWith('status:'))).toEqual(['status:DESK: 1 ON SHIFT']);
    expect(r.log).toContain('desk:silence');
    expect(r.log.indexOf('dialReady')).toBeGreaterThan(r.log.indexOf(`msg:${a[1]!.handle}:${said('fa2.count2')}`));
    expect(r.log.at(-1)).toBe('requestDesk');
    expect(r.core.state.contactStates.ally!.online).toBe(false);
    expect(r.log.some((l) => l.startsWith('ring:'))).toBe(false);
  });

  it('FA3: the next typed line is echoed by lowtide with one word swapped, as the only live TTS', async () => {
    const r = deskRig({ hold: [25_000] });
    r.core.state.shownFacts.push('found:F1', 'found:F2', 'found:F3', 'found:F4');
    const running = r.run();
    await tick();
    await tick();
    await r.bridge.onPlayerInput('please check the fax');
    r.held.get(25_000)?.();
    await running;
    expect(r.cast.calls).toHaveLength(1);
    const f = r.cast.calls[0]!.authorisedFragment!;
    expect(f.id).toBe('ECHO');
    expect(f.value).not.toMatch(/\bfax\b/);
    expect(f.value).toMatch(/check the (phone|mail|page|log|line|chair|desk)/);
    expect(r.live).toEqual(['af_nova|check the phone']);
    expect(r.log).toContain(`presence:${r.graph.contacts[2]!.handle}:true`);
  });

  it('typed "dial" in the silence goes straight to FA5, with no still line; the dial button works', async () => {
    const r = deskRig({ hold: [31_000] });
    const running = r.run();
    await tick();
    await tick();
    await tick();
    expect(r.bridge.dialRequested()).toBe(true); // what App calls on the DIAL press
    await running;
    expect(r.lines.some((l) => l.includes(said('fa4.still')))).toBe(false);
    expect(r.log.at(-1)).toBe('requestDesk');
  });

  it('typed text with a dial word is not a turn: it never reaches the core or the model', async () => {
    const r = deskRig({ hold: [31_000] });
    const running = r.run();
    await tick();
    await tick();
    await tick();
    const before = r.core.state.shownFacts.length;
    await r.bridge.onPlayerInput('dial');
    await running;
    expect(r.core.state.shownFacts.length).toBe(before);
    expect(r.cast.calls).toHaveLength(0);
  });

  it('FA5: grant says there you are; deny gives the bluff once; both lead to the dial', async () => {
    const grant = deskRig();
    await grant.run();
    grant.bridge.cameraResult(true);
    await tick();
    expect(grant.lines.at(-1)).toBe(`af_nova|${said('fa5.grant')}`);
    const deny = deskRig();
    await deny.run();
    deny.bridge.cameraResult(false);
    await tick();
    expect(deny.lines.at(-1)).toBe(`af_nova|${said('fa5.deny')}`);
    for (const r of [grant, deny]) expect(r.bridge.dialRequested()).toBe(true);
  });

  it('no ring before the DIAL press: nothing in FA1 to FA5 rings, DIAL starts INCOMING first, then at most three rings', async () => {
    const r = deskRig({ hold: [RING_WAIT] });
    await r.run();
    r.bridge.cameraResult(false);
    await tick();
    expect(r.ring.play).not.toHaveBeenCalled();
    expect(r.bridge.dialRequested()).toBe(true);
    await tick();
    const i = r.log.indexOf('incoming');
    expect(i).toBeGreaterThan(-1);
    expect(r.log.indexOf('ring:3')).toBeGreaterThan(i); // the text comes first
    expect(r.ring.play).toHaveBeenCalledTimes(1);
    expect(r.ring.play).toHaveBeenCalledWith(3);
    r.held.get(RING_WAIT)?.();
  });

  it('FA6 to FA8, answered: the ring stops on answer, the voice answers plain, four reveal lines, one last ring, then the close offer', async () => {
    const r = deskRig({ hold: [RING_WAIT] });
    await r.run();
    r.bridge.cameraResult(true);
    r.bridge.dialRequested();
    await tick();
    r.bridge.answer();
    for (let i = 0; i < 10; i++) await tick();
    const voice = r.lines.filter((l) => l.startsWith('af_sky|')).map((l) => l.slice(7));
    expect(voice.slice(0, 2)).toEqual([said('fa6.answer'), 'six two zero... one five eight... four zero three... nine seven seven.']);
    expect(voice.slice(2, 6)).toEqual(revealLinesFor('night-desk'));
    expect(r.ring.play.mock.calls).toEqual([[3], [1]]); // never a second ring in FA6; exactly one in FA8
    expect(r.log.indexOf('ring:stop')).toBeLessThan(r.log.indexOf('ring:1'));
    expect(r.log.filter((l) => l === 'desk:ring-back:answered')).toHaveLength(1);
    expect(r.log.indexOf('openReveal')).toBeGreaterThan(-1);
    expect(r.log.at(-1)).toBe('offerClose');
    expect(r.live).toEqual([]);
  });

  it('FA6 missed: five seconds after the third ring the voice answers anyway, with the same event and the same lines', async () => {
    const r = deskRig(); // every sleep is instant: the ring times out at once
    await r.run();
    r.bridge.cameraResult(true);
    r.bridge.dialRequested();
    for (let i = 0; i < 12; i++) await tick();
    expect(r.log.filter((l) => l === 'desk:ring-back:answered')).toHaveLength(1);
    expect(r.lines.some((l) => l === `af_sky|${said('fa6.answer')}`)).toBe(true);
    expect(r.log.at(-1)).toBe('offerClose');
  });

  it('the presence blip: lowtide shows for about a second and leaves, once, with no message', async () => {
    const r = deskRig();
    await r.bridge.presenceBlip();
    await r.bridge.presenceBlip();
    const l = r.graph.contacts[2]!.handle;
    expect(r.log).toEqual([`presence:${l}:true`, `presence:${l}:false`]);
  });

  it('Beat 1 opens with the Night Desk line, not the Wakefield one', async () => {
    const r = deskRig();
    void r.bridge.runBeat1();
    for (let i = 0; i < 6; i++) await tick();
    expect(r.lines[0]).toBe(`bm_george|${DESK_OPENING}`);
    expect(DESK_OPENING).toBe("oh, you're here. sorry. it's been quiet.");
  });
});

describe('Night Desk final act: review fixes', () => {
  it('FA5 never strands the ring-back: if the shell never answers requestDesk, a typed "dial" counts as a refusal and rings', async () => {
    const r = deskRig();
    await r.run(); // requestDesk() is called and nobody calls cameraResult()
    expect(r.log.at(-1)).toBe('requestDesk');
    await r.bridge.onPlayerInput('dial');
    await tick();
    expect(r.ring.play).toHaveBeenCalledWith(3);
    expect(r.log).toContain('incoming');
    expect(r.lines).toContain(`af_nova|${said('fa5.deny')}`); // the refusal's bluff line, once
  });

  it('FA5: the dial button (dialRequested) in the camera act also rings', async () => {
    const r = deskRig();
    await r.run();
    expect(r.bridge.dialRequested()).toBe(true);
    await tick();
    expect(r.ring.play).toHaveBeenCalledWith(3);
  });

  it('a DIAL press before the dial is reachable is kept: the first click ends at INCOMING, with no second or third press', async () => {
    for (const early of ['roll', 'silence']) {
      const r = deskRig({ hold: early === 'silence' ? [31_000] : [] });
      const running = r.run();
      if (early === 'roll') {
        // the sleeps are instant, so the act is held open by the echo wait: it sits in await-echo until a line or the timeout
        (r.bridge as unknown as { act: string }).act = 'roll';
        expect(r.bridge.dialRequested()).toBe(true); // swallowed before: false in the roll, so the click did nothing
      } else {
        for (let i = 0; i < 3; i++) await tick();
        expect(r.bridge.dialRequested()).toBe(true);
      }
      await running;
      r.bridge.cameraResult(true);
      for (let i = 0; i < 4; i++) await tick();
      expect(r.ring.play, early).toHaveBeenCalledWith(3);
      expect(r.log, early).toContain('incoming');
    }
  });

  it('a saved early DIAL rings only after the camera line has finished (one scare per beat), and a later press still works', async () => {
    for (const granted of [true, false]) {
      const r = deskRig({ hold: [31_000] });
      const tts = (r.bridge as unknown as { d: { tts: { speakLine: (v: string, t: string, s?: () => void) => Promise<void> } } }).d.tts;
      const orig = tts.speakLine;
      let release!: () => void;
      const gate = new Promise<void>((res) => (release = res));
      const line = granted ? said('fa5.grant') : said('fa5.deny');
      tts.speakLine = async (v, t, onStart) => {
        await orig(v, t, onStart);
        if (t === line) await gate; // the camera line is still playing
      };
      const running = r.run();
      for (let i = 0; i < 3; i++) await tick();
      expect(r.bridge.dialRequested()).toBe(true); // early press, in the silence
      await running;
      r.bridge.cameraResult(granted);
      for (let i = 0; i < 6; i++) await tick();
      expect(r.lines, String(granted)).toContain(`af_nova|${line}`);
      expect(r.ring.play, String(granted)).not.toHaveBeenCalled(); // not while the camera line plays
      expect(r.log).not.toContain('incoming');
      release();
      for (let i = 0; i < 6; i++) await tick();
      expect(r.ring.play, String(granted)).toHaveBeenCalledWith(3);
      expect(r.log.filter((l) => l === 'incoming')).toHaveLength(1);
    }
  });

  it('a typed "dial" in FA3 stays an ordinary line for the echo', async () => {
    const r = deskRig();
    (r.bridge as unknown as { act: string }).act = 'await-echo';
    expect(r.bridge.dialRequested(true)).toBe(false);
  });

  it('a question with a dial word in it ("who did i call?") in the silence is a line, not the DIAL press', async () => {
    const r = deskRig({ hold: [31_000] });
    const running = r.run();
    for (let i = 0; i < 3; i++) await tick();
    await r.bridge.onPlayerInput('who did i call?');
    for (let i = 0; i < 4; i++) await tick();
    expect(r.log).not.toContain('requestDesk');
    expect(r.bridge.dialRequested()).toBe(true); // still waiting; the real press goes on
    await running;
  });

  it('reporting F4 through onPlayerInput starts the final act: the FA1 line comes, the dial hint does not', async () => {
    const r = deskRig();
    r.core.state.unlockedFragments.push('F1', 'F2', 'F3', 'F4');
    r.core.state.shownFacts.push('found:F1', 'found:F2', 'found:F3');
    await r.bridge.onPlayerInput('one five eight');
    for (let i = 0; i < 10; i++) await tick();
    expect(r.core.foundIds()).toEqual(['F1', 'F2', 'F3', 'F4']);
    expect(r.lines.some((l) => l === `bm_george|${said('fa1.handover')}`)).toBe(true);
    expect(r.lines.some((l) => l.includes("that's all four. dial it."))).toBe(false);
    expect(r.log).toContain('requestDesk');
  });

  it('the desk voice does not get Wakefield\'s authored "you called." first reply', async () => {
    const r = deskRig();
    const voice = { ...r.graph.contacts.find((c) => c.id === 'voice')!, authorisedFragment: r.graph.fragments[0] };
    await r.bridge.scheduleNextContact(voice);
    expect(r.lines).not.toContain('af_sky|you called.');
    expect(r.cast.calls).toHaveLength(1);
  });
});

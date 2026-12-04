import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { generate } from '../../generator.js';
import { solve } from '../../../solver/index.js';
import { newGame, solveWithLadder, playTyped, spoken } from '../../../solver/ladder.js';
import { contractsFor, MAIL_ASK } from '../../../contracts/index.js';
import { extractFacts } from '../../../parser/index.js';
import { NUMBER_WORDS } from '../../../parser/digits.js';
import { wakefieldEcho } from '../wakefield/echo-rules.js';
import { nightDeskAsk } from './case.js';
import { NIGHT_DESK_ECHO_CLASSES, nightDeskEcho } from './echo-rules.js';

const fixture = <T>(name: string): T => JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', name), 'utf8')) as T;

describe('Wakefield and the random seeds are untouched', () => {
  it('generate(0) deep-equals the graph taken before episode 2 existed', () => {
    expect(generate(0)).toEqual(fixture('wakefield-seed0.json'));
    expect('caseId' in generate(0)).toBe(false);
  });

  it('seeds 1 to 99 hash to the pinned value', () => {
    const all = Array.from({ length: 99 }, (_, i) => generate(i + 1));
    expect(createHash('sha256').update(JSON.stringify(all)).digest('hex')).toBe('c67d3745c94d4ba546870c19696125a5a68a101c1d78295983dc5da1922a8941'); // re-pinned when every cue began to name the item and the ally (only fragment cue text changed)
  });

  it('generate(seed) and generate(seed, "wakefield") are the same graph', () => {
    for (const s of [0, 1, 42]) expect(generate(s, 'wakefield')).toEqual(generate(s));
  });

  it('an unknown case id throws', () => {
    expect(() => generate(0, 'nope')).toThrow(RangeError);
  });
});

describe('echo factory', () => {
  const golden = fixture<{ lines: string[]; sets: string[][]; gold: Record<string, unknown> }>('wakefield-echo-golden.json');
  it('wakefieldEcho output is identical to the output taken before the factory existed', () => {
    for (let s = 0; s < 25; s++) {
      for (const l of golden.lines) expect(wakefieldEcho([l], s)).toEqual(golden.gold[`${s}|${l}`]);
      golden.sets.forEach((set, i) => expect(wakefieldEcho(set, s)).toEqual(golden.gold[`${s}|set${i}`]));
    }
  });

  it('night-desk swaps one desk noun and never a digit or a number word', () => {
    for (const w of Object.values(NIGHT_DESK_ECHO_CLASSES).flat()) expect(NUMBER_WORDS.has(w)).toBe(false);
    for (let s = 0; s < 25; s++) {
      const out = nightDeskEcho(['check the fax six two zero 620'], s)!;
      expect(out.from).toBe('fax');
      expect(NIGHT_DESK_ECHO_CLASSES.thing).toContain(out.to);
      expect(out.text.replace(out.to, out.from)).toBe('check the fax six two zero 620');
    }
    expect(nightDeskEcho(['six two zero'], 1)).toBeNull();
  });
});

describe('night-desk case graph', () => {
  const g = generate(0, 'night-desk');

  it('has four fragments, four gates, a four-group code in clock order', () => {
    expect(g.caseId).toBe('night-desk');
    expect(g.fragments.map((f) => f.id)).toEqual(['F1', 'F2', 'F3', 'F4']);
    expect(g.gates.map((x) => x.id)).toEqual(['G1', 'G2', 'G3', 'G4']);
    expect(g.relayCode).toBe('620-158-403-977');
    const byTime = [...g.fragments].sort((a, b) => /(\d\d:\d\d)/.exec(a.value)![1]!.localeCompare(/(\d\d:\d\d)/.exec(b.value)![1]!));
    expect(byTime.map((f) => /\b(\d{3})\b/.exec(f.value)![1]).join('-')).toBe(g.relayCode);
  });

  it('every fragment value holds exactly one standalone 3-digit group and one HH:MM time (no decoys)', () => {
    for (const f of g.fragments) {
      expect(f.value.match(/\b\d{3}\b/g), f.id).toHaveLength(1);
      expect(f.value.match(/\b\d\d:\d\d\b/g), f.id).toHaveLength(1);
      expect(f.value).not.toMatch(/\b(217|311|305)\b/);
      expect((f.cue ?? '').replaceAll(g.contacts[0]!.handle, 'the ally')).not.toMatch(/\d/); // the ally handle (wren19) holds digits
    }
  });

  it('the solver proves it, and the ladder alone opens every gate', () => {
    expect(solve(g).passed).toBe(true);
    expect(solveWithLadder(g).turns).toBeGreaterThan(0);
    expect(playTyped(g)).toBeGreaterThan(0);
  });

  it('F4 arrives for a player who never asks about the mail', () => {
    // Junk and location asks never carry the mail-ask fact, so only the delivery ladder can open G4.
    for (const input of ['zzz qqq', 'where is the case file kept?']) {
      const core = newGame(g);
      let turns = 0;
      while (core.foundIds().length < 4 && turns++ < 40) {
        const lead = core.currentLead();
        core.submit(lead ? spoken(/\b(\d{3})\b/.exec(lead.value)![1]!, turns) : input);
      }
      expect(core.state.shownFacts).not.toContain(MAIL_ASK);
      expect(core.foundIds()).toEqual(['F1', 'F2', 'F3', 'F4']);
    }
  });

  it('a mail ask opens G4 at once, once F2 is found, and not before', () => {
    const core = newGame(g);
    expect(core.submit('hello').unlockedFragment?.id).toBe('F1');
    expect(core.submit('say it again, the extension?').unlockedFragment).toBeNull(); // F1 is still the open lead
    core.submit('four oh three');
    core.submit('six two zero');
    expect(core.foundIds()).toEqual(['F1', 'F2']);
    expect(core.submit('check the mail').unlockedFragment?.id).toBe('F4');
    core.submit('one five eight');
    expect(core.submit('where is the log kept?').unlockedFragment?.id).toBe('F3');
  });

  it('a wrong group is a miss and finds nothing: the model-free core owns progress', () => {
    const core = newGame(g);
    core.submit('hello');
    const r = core.submit('three one one');
    expect(r.found).toBeUndefined();
    expect(core.foundIds()).toEqual([]);
  });

  it('each mail-ask keyword fires the contract, one by one', () => {
    for (const k of ['mail', 'email', 'e-mail', 'message', 'inbox', 'header', 'headers']) {
      expect(extractFacts(`tell me about the ${k}`, contractsFor(g)), k).toContain(MAIL_ASK);
    }
    expect(extractFacts('what about the fax', contractsFor(g))).not.toContain(MAIL_ASK);
  });

  it('Wakefield does not listen for mail-ask', () => {
    expect(extractFacts('any mail or message in the inbox headers', contractsFor(generate(0)))).not.toContain(MAIL_ASK);
  });

  it('the camera bluff is the authored night-desk line, and Wakefield keeps its own', () => {
    expect(newGame(g).denyPermission('camera')).toMatch(/the desk knows where you are/);
    expect(newGame(generate(0)).denyPermission('camera')).toBe('i can see you. you look tired.');
  });

  it('hints come from the night-desk file', () => {
    const core = newGame(g);
    core.submit('hello');
    expect(core.hint()!.text).toMatch(/fax/);
  });

  it('after two groups, ordinary location questions about the rota or log count as asked, and the hint names the rota', () => {
    for (const q of ['where is the rota?', 'where is the log kept?', 'where is the schedule', 'where are the desk logs', 'what about the roster']) {
      const core = newGame(g);
      core.submit('hello'); // F1 delivered
      core.submit('four zero three'); // F1 found
      core.submit('anything'); // F2 delivered by the ladder or the gate
      while (core.currentLead()?.id !== 'F2' && core.state.unlockedFragments.length < 2) core.submit('and so');
      core.submit('six two zero'); // F2 found
      expect(core.currentLead()).toBeNull();
      const hint = core.hint()!;
      expect(hint.text).toMatch(/rota/);
      expect(hint.text).not.toMatch(/say hi|\bhello\b/);
      expect(extractFacts(q, contractsFor(g))).toContain('where-kept');
      const r = core.submit(q);
      expect(r.unlockedFragment?.id, q).toBe('F3');
    }
  });

  it('before anything is delivered the hint says hello; a second ask goes to rung 2 and stays there', () => {
    const core = newGame(g);
    const first = core.hint()!;
    expect(first.text).toMatch(/say hi/);
    expect(first.rung).toBe(1);
    expect(core.hint()!.rung).toBe(2);
    expect(core.hint()!.rung).toBe(2);
  });

  it('every ask hint is plain text with no digit and no number word', () => {
    for (const id of ['F1', 'F2', 'F3', 'F4']) {
      for (const rung of [1, 2] as const) {
        const t = nightDeskAsk(g, id, rung)!.replaceAll(g.contacts[0]!.handle, 'ally'); // the handle itself has digits
        expect(t, `${id}:${rung}`).toBeTruthy();
        expect(t).not.toMatch(/\d/);
        expect(t.split(/\W+/).filter((w) => NUMBER_WORDS.has(w.toLowerCase()))).toEqual([]);
        expect(t).not.toMatch(/\{|\}/); // the ally mark is filled
      }
    }
  });
});

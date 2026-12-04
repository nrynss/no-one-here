import { describe, expect, it } from 'vitest';
import type { GuidedCore } from '../../shell/app/guided-types.js';
import { generate } from '../case/generator.js';
import type { CaseGraph, Fragment, SaveState } from '../case/types.js';
import { ACCEPT_FLOOR_AT, GameCore, GUIDED_MARK, NUDGE_FRAGMENT_AT } from '../contracts/index.js';
import { dialDigits } from './dial.js';
import { allGuidedTexts, cueFor, hintText } from './hints.js';
import { floorLine, guidedLineTexts } from './lines.js';
import { newGame } from '../solver/ladder.js';
import { REGISTER_BANNED } from '../../scripts/eval-gate.js';

const now = '2000-01-01T00:00:00.000Z';
const blank = (seed = 0): SaveState => ({ seed, unlockedFragments: [], shownFacts: [], contactStates: {}, currentBeat: 1, endingReached: null, createdAt: now, updatedAt: now });
const wake = (): { graph: CaseGraph; core: GameCore } => {
  const graph = generate(0);
  return { graph, core: new GameCore(graph, blank()) };
};
const reload = (graph: CaseGraph, core: GameCore): GameCore => new GameCore(graph, JSON.parse(JSON.stringify(core.state)) as SaveState);

describe('delivered is not found', () => {
  it('F1 is delivered by the greeting; its group stays out of the dialer until the player reports it', () => {
    const { core } = wake();
    expect(core.submit('hello').unlockedFragment?.id).toBe('F1');
    expect(core.found('F1')).toBe(false);
    expect(core.currentLead()?.id).toBe('F1');
    expect(core.dialDigits().every((d) => d === null)).toBe(true);
    const r = core.submit('the fax says 3 1 4');
    expect(r.found?.id).toBe('F1');
    expect(r.unlockedFragment?.id).toBe('F2'); // the next lead arrives with the acknowledgement
    expect(core.dialDigits().join('')).toBe('314'); // nulls join as empty: only the F1 slots are filled
  });

  it('dialDigits fills a group only for found ids', () => {
    const graph = generate(0);
    expect(dialDigits(graph, []).every((d) => d === null)).toBe(true);
    expect(dialDigits(graph, ['F1']).join('')).toBe('314'); // F1 is the last group in the relay code
  });

  it('GameCore.dialDigits reads found, not delivered', () => {
    const { core } = wake();
    core.submit('hello');
    core.submit('zzz');
    expect(core.state.unlockedFragments).toEqual(['F1']);
    expect(core.dialDigits().filter((d) => d !== null)).toHaveLength(0);
  });

  it('a wrong group keeps the lead and a plausible guess is a partial with the lead id', () => {
    const { core } = wake();
    core.submit('hello');
    const r = core.submit('it is the ledger');
    expect(r.partial).toBe('F1');
    expect(r.found).toBeUndefined();
    expect(core.submit('it says 315').partial).toBe('F1');
    expect(core.found('F1')).toBe(false);
    for (const t of ['hidden source comment', 'voicemail']) expect(core.submit(t).partial).toBe('F1');
  });

  it('junk is not a partial', () => {
    const { core } = wake();
    core.submit('hello');
    expect(core.submit('zzz').partial).toBeUndefined();
  });

  it('a second report of the same group changes nothing', () => {
    const { core } = wake();
    core.submit('hello');
    core.submit('314');
    const before = JSON.stringify(core.state.shownFacts.filter((k) => k.startsWith('found:')));
    const r = core.submit('314');
    expect(r.found).toBeUndefined();
    expect(JSON.stringify(core.state.shownFacts.filter((k) => k.startsWith('found:')))).toBe(before);
  });

  it('only the current lead accepts: F2 digits typed while F1 is open do nothing', () => {
    const { core } = wake();
    core.submit('hello');
    expect(core.submit('971').found).toBeUndefined();
    expect(core.found('F2')).toBe(false);
  });

  it('a report is read from the player line in any ordinary form', () => {
    for (const say of ['314', '3 1 4', 'three one four', 'three-one-four', 'it is three fourteen']) {
      const { core } = wake();
      core.submit('hello');
      expect(core.submit(say).found?.id, say).toBe('F1');
    }
  });
});

describe('location asks only deliver or reveal', () => {
  it('"where is the fax?" never fills a group and never arms the archive', () => {
    const { core } = wake();
    core.submit('hello');
    for (let i = 0; i < 3; i++) expect(core.submit('where is the fax?').found).toBeUndefined();
    expect(core.asked('where-kept')).toBe(false);
    expect(core.dialDigits().every((d) => d === null)).toBe(true);
  });

  it('"where is the case file kept?" before F1 is remembered and counts after F2 is found', () => {
    const { core } = wake();
    expect(core.submit('where is the case file kept?').facts).toContain('where-kept');
    expect(core.state.unlockedFragments).toEqual(['F1']); // still greets: the first line is the greeting
    core.submit('314');
    expect(core.state.unlockedFragments).toEqual(['F1', 'F2']);
    // F2 found: G3 opens on that very turn, without a second ask.
    const r = core.submit('971');
    expect(r.found?.id).toBe('F2');
    expect(r.unlockedFragment?.id).toBe('F3');
  });

  it('the same phrase asked after F2 found also opens the archive', () => {
    const { core } = wake();
    core.submit('hello');
    core.submit('314');
    expect(core.submit('971').unlockedFragment).toBeNull();
    expect(core.submit('where is the case file kept?').unlockedFragment?.id).toBe('F3');
  });

  it('G3 itself needs F2 found: with G2 stuck, asking about the file never delivers F3', () => {
    const graph = generate(0);
    graph.gates[1]!.requiredFacts = ['never']; // F2 can never be delivered
    const st = blank();
    st.unlockedFragments = ['F1'];
    st.shownFacts = [GUIDED_MARK, 'greeting', 'found:F1'];
    const core = new GameCore(graph, st);
    for (let i = 0; i < 6; i++) core.submit('where is the case file kept?');
    expect(core.state.unlockedFragments).not.toContain('F3');
  });

  it('F3 is never delivered before F2 is found, however often the file is asked about', () => {
    const { core } = wake();
    core.submit('where is the case file kept?');
    for (let i = 0; i < 4; i++) core.submit('where is the case file kept?');
    expect(core.state.unlockedFragments).not.toContain('F3');
    expect(core.found('F2')).toBe(false);
  });

  it('asking where does not fill the group: F3 delivered, nothing found', () => {
    const { core } = wake();
    core.submit('hello');
    core.submit('314');
    core.submit('971');
    core.submit('where is the case file kept?');
    expect(core.found('F3')).toBe(false);
    expect(core.dialDigits().filter((d) => d !== null)).toHaveLength(6);
  });
});

describe('the acceptance floor and the one state machine', () => {
  it('the lead is accepted on its fifth unaccepted turn, with the floor flag', () => {
    const { core } = wake();
    core.submit('hello');
    const out = Array.from({ length: ACCEPT_FLOOR_AT }, () => core.submit('zzz'));
    expect(out.slice(0, -1).every((r) => r.found === undefined)).toBe(true);
    expect(out.at(-1)?.found?.id).toBe('F1');
    expect(out.at(-1)?.viaFloor).toBe(true);
  });

  it('while a lead is open the delivery ladder is frozen: junk never delivers F2 early', () => {
    const { core } = wake();
    core.submit('hello');
    for (let i = 0; i < ACCEPT_FLOOR_AT - 1; i++) {
      const r = core.submit('zzz');
      expect(r.nudge).toBeUndefined();
      expect(r.unlockedFragment).toBeNull();
    }
    expect(core.state.unlockedFragments).toEqual(['F1']);
  });

  it('a fresh fact is not a miss; a partial guess is', () => {
    const { core } = wake();
    core.submit('hello');
    for (let i = 0; i < 20; i++) core.submit(i === 0 ? 'what about the site' : 'is it the ledger'); // 1 free, then partials
    expect(core.found('F1')).toBe(true);
    const { core: c2 } = wake();
    c2.submit('hello');
    c2.submit('what about the site'); // fresh: free
    for (let i = 0; i < ACCEPT_FLOOR_AT - 1; i++) expect(c2.submit('zzz').found).toBeUndefined();
    expect(c2.submit('zzz').found?.id).toBe('F1'); // five misses after the free turn
  });

  it('the turn that carried a finding is not a miss for the next gate', () => {
    const { core } = wake();
    core.submit('hello');
    core.submit('314');
    core.submit('971'); // F2 found; G3 waits for where-kept
    expect(core.submit('zzz').nudge).toEqual({ gate: 'G3', rung: 1 });
    expect(core.submit('zzz').nudge).toEqual({ gate: 'G3', rung: 2 });
    expect(core.submit('zzz').unlockedFragment?.id).toBe('F3');
  });

  it('a floor ack is said once per role', () => {
    const { core } = wake();
    expect(core.floorAck('ally')).toBe(floorLine('ally'));
    expect(core.floorAck('ally')).toBeNull();
    expect(core.floorAck('watcher')).toBe(floorLine('watcher'));
  });

  it('NUDGE_FRAGMENT_AT is still the delivery ladder (3)', () => {
    expect(NUDGE_FRAGMENT_AT).toBe(3);
    expect(ACCEPT_FLOOR_AT).toBe(5);
  });
});

describe('save compatibility', () => {
  it('a new-format save with F1 delivered and nothing found: F1 is NOT found after a reload', () => {
    const { graph, core } = wake();
    core.submit('hello'); // writes the marker on the first submit
    expect(core.state.shownFacts).toContain(GUIDED_MARK);
    const again = reload(graph, core);
    expect(again.found('F1')).toBe(false);
    expect(again.currentLead()?.id).toBe('F1');
    expect(again.dialDigits().every((d) => d === null)).toBe(true);
  });

  it('an old save (no marker, fragments delivered) keeps its digits: all delivered count as found', () => {
    const graph = generate(0);
    const st = blank();
    st.unlockedFragments = ['F1', 'F2', 'F3'];
    st.shownFacts = ['greeting', 'site-pointer'];
    const core = new GameCore(graph, st);
    expect(core.foundIds()).toEqual(['F1', 'F2', 'F3']);
    expect(core.dialDigits().join('')).toBe('086971314');
    expect(core.currentLead()).toBeNull();
  });

  it('a save with nothing delivered and no marker is simply new', () => {
    const core = new GameCore(generate(0), blank());
    expect(core.foundIds()).toEqual([]);
  });

  it('resume (a): F1 and F2 found, F3 undelivered, the archive lead is not open yet', () => {
    const { graph, core } = wake();
    for (const t of ['hello', '314', '971']) core.submit(t);
    const again = reload(graph, core);
    expect(again.foundIds()).toEqual(['F1', 'F2']);
    expect(again.currentLead()).toBeNull();
    expect(again.state.unlockedFragments).toEqual(['F1', 'F2']);
    expect(again.submit('where is the case file kept?').unlockedFragment?.id).toBe('F3');
  });

  it('resume (b): F3 delivered, not found: the lead is F3 and its hint rung is rebuilt', () => {
    const { graph, core } = wake();
    for (const t of ['hello', '314', '971', 'where is the case file kept?']) core.submit(t);
    expect(core.hint()?.rung).toBe(1);
    const again = reload(graph, core);
    expect(again.currentLead()?.id).toBe('F3');
    expect(again.hintRung('F3')).toBe(1);
    expect(again.hint('F3')?.rung).toBe(2);
    expect(again.hint('F3')?.rung).toBe(2);
    expect(again.dialDigits().filter((d) => d !== null)).toHaveLength(6);
  });
});

describe('hints and cues', () => {
  it('rung 1 names the place, rung 2 narrows inside it, and a hint is not a turn', () => {
    const { core } = wake();
    core.submit('hello');
    const a = core.hint('F1')!;
    const b = core.hint('F1')!;
    expect(a).toMatchObject({ lead: 'F1', rung: 1 });
    expect(a.text).toMatch(/fax/i);
    expect(b.rung).toBe(2);
    expect(b.text).not.toBe(a.text);
    for (let i = 0; i < 10; i++) core.hint(); // hints alone never reach the floor
    expect(core.found('F1')).toBe(false);
    expect(core.hint('F2')).toBeNull(); // not the open lead
  });

  it('no lead, no hint', () => {
    const { core } = wake();
    expect(core.hint()).toBeNull();
  });

  const MEDIA: Fragment['medium'][] = ['chat', 'email', 'fax', 'archive', 'dialer'];
  it('every seed gets medium-driven cues and hints that name the place, in every medium order', () => {
    const seen = new Set<string>();
    for (let s = 1; s < 100; s++) {
      const g = generate(s);
      seen.add(g.fragments.map((f) => f.medium).join('/'));
      for (const f of g.fragments) {
        expect(f.cue, `seed ${s} ${f.id}`).toBeTruthy();
        expect(f.cue).toBe(cueFor(g, f));
        for (const r of [1, 2] as const) expect(hintText(g, f, r).length).toBeGreaterThan(10);
      }
    }
    expect(seen.size).toBeGreaterThan(10); // many different shuffles were exercised
    for (const m of MEDIA) {
      // one seed per medium, in whichever slot it landed
      let hit = false;
      for (let s = 1; s < 100 && !hit; s++) {
        const g = generate(s);
        const f = g.fragments.find((x) => x.medium === m);
        if (!f) continue;
        hit = true;
        const place = { fax: /fax/i, email: /mail|message/i, chat: /message|mail/i, archive: /archive|page/i, dialer: /dialer|log/i }[m];
        expect(hintText(g, f, 1), `${m} rung 1`).toMatch(place);
        expect(f.cue, `${m} cue`).toMatch(place);
      }
      expect(hit, m).toBe(true);
    }
  });

  it('a random seed with F1 in the archive plays through hints and partials of its own medium', () => {
    let found = 0;
    for (let s = 1; s < 100 && found < 3; s++) {
      const g = generate(s);
      if (g.fragments[0]!.medium === 'fax') continue;
      found++;
      const core = new GameCore(g, blank(s));
      core.submit('hello');
      const m = g.fragments[0]!.medium;
      const word = { chat: 'voicemail', email: 'message', archive: 'archive', dialer: 'dialer', fax: 'fax' }[m];
      expect(core.submit(`maybe the ${word}`).partial, `seed ${s} ${m}`).toBe('F1');
      expect(core.hint()?.text).toBeTruthy();
    }
    expect(found).toBe(3);
  });

  it('every cue and hint: no digit, no hidden text, no ordering rule, no chase, passes the register check', () => {
    const texts = [...allGuidedTexts(), ...guidedLineTexts()];
    // Every cue names the ally (a handle such as torch042 has digits in it), never says "tell them" and never the old MAIL tab.
    for (let s = 0; s < 100; s++) {
      const g = generate(s);
      for (const f of g.fragments) {
        expect(f.cue, f.cue).toContain(`tell ${g.contacts[0]!.handle}`);
        texts.push(f.cue!.replaceAll(g.contacts[0]!.handle, 'the ally'));
      }
    }
    for (const t of texts) {
      expect(t, t).not.toMatch(/tell them|MAIL tab/i);
      expect(t, t).not.toMatch(/\d/);
      expect(t, t).not.toMatch(/comment|hidden|back to front|alphabetic|printed order|reverse/i);
      expect(t, t).not.toMatch(/i'?ll take it from here|coming for you|behind you|i'?m coming|find you/i);
      for (const re of REGISTER_BANNED) expect(re.test(t), `${re} in ${t}`).toBe(false);
    }
  });

  it('the F3 hint may say view the page source and must not say what is in it', () => {
    const g = generate(0);
    const f3 = g.fragments[2]!;
    expect(hintText(g, f3, 2)).toMatch(/view the page source/);
    expect(hintText(g, f3, 2).replaceAll(g.contacts[0]!.handle, 'the ally')).not.toMatch(/comment|\d/);
  });
});

describe('duplicate groups', () => {
  it('two fragments with the same group fill two different slots, and each is accepted on its own turn', () => {
    const graph = generate(0);
    graph.fragments[1]!.value = graph.fragments[1]!.value.replace('971', '314');
    graph.relayCode = '314-314-086'; // F2 and F1 share a group
    const slots = dialDigits(graph, ['F1', 'F2']).join('');
    expect(slots).toBe('314314');
    const core = new GameCore(graph, blank());
    core.submit('hello');
    expect(core.submit('314').found?.id).toBe('F1');
    expect(core.submit('314').found?.id).toBe('F2');
    expect(core.dialDigits().join('')).toBe('314314');
  });
});

describe('newGame helper', () => {
  it('starts empty', () => {
    expect(newGame(generate(0)).foundIds()).toEqual([]);
  });
});

describe('shared types', () => {
  it('GameCore satisfies the GuidedCore port the shell slices read', () => {
    const core: GuidedCore = newGame(generate(0));
    expect(core.currentLead()).toBeNull();
  });
});

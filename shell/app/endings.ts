// Ending text. The authored files are core/case/seeds/<case>/endings/*.txt, bundled at build time (both cases).
// Unfinished has no text (game state only).
const files = import.meta.glob(['/core/case/seeds/wakefield/endings/*.txt', '/core/case/seeds/night-desk/endings/*.txt'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const byName = (name: string, bundle: Record<string, string>, caseId = 'wakefield'): string => {
  const hit = Object.entries(bundle).find(([p]) => p.endsWith(`/${caseId}/endings/${name}.txt`) || (caseId === 'wakefield' && !p.includes('/night-desk/') && p.endsWith(`/${name}.txt`)));
  return hit ? hit[1].trim() : '';
};

/** Escape: the lines before the last blank line fade in as the screen dims; the last line is the one that holds. */
export function escapeParts(text: string): { body: string; held: string } {
  const lines = text.trim().split('\n');
  const held = lines.pop() ?? '';
  return { body: lines.join('\n').trim(), held };
}

const flat = (t: string): string => t.replace(/\s*\n+\s*/g, ' ');

/** The ending text of a case (`graph.caseId`; none means Wakefield). */
export function endingsFor(caseId = 'wakefield'): { escape: { body: string; held: string }; longNight: string } {
  return { escape: escapeParts(byName('escape', files, caseId)), longNight: flat(byName('long-night', files, caseId)) };
}

export const ESCAPE = endingsFor().escape;
/** Long Night: one contact message, shown as a single line of chat. */
export const LONG_NIGHT = endingsFor().longNight;
export { byName as endingText };

// Ending text. The authored files are core/case/seeds/wakefield/endings/*.txt, bundled at build time.
// Unfinished has no text (game state only).
const files = import.meta.glob('/core/case/seeds/wakefield/endings/*.txt', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const byName = (name: string, bundle: Record<string, string>): string => {
  const hit = Object.entries(bundle).find(([p]) => p.endsWith(`/${name}.txt`));
  return hit ? hit[1].trim() : '';
};

/** Escape: the lines before the last blank line fade in as the screen dims; the last line is the one that holds. */
export function escapeParts(text: string): { body: string; held: string } {
  const lines = text.trim().split('\n');
  const held = lines.pop() ?? '';
  return { body: lines.join('\n').trim(), held };
}

export const ESCAPE = escapeParts(byName('escape', files));
/** Long Night: one contact message, shown as a single line of chat. */
export const LONG_NIGHT = byName('long-night', files).replace(/\s*\n+\s*/g, ' ');
export { byName as endingText };

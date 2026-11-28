/**
 * Minimal view-source highlighter. Returns plain segments (never HTML strings) so the component
 * renders them as text nodes and nothing in the source can execute.
 */
export type SourceKind = 'text' | 'tag' | 'value' | 'comment';
export interface SourceSegment {
  kind: SourceKind;
  text: string;
}

const TOKEN = /<!--[\s\S]*?(?:-->|$)|<[!/?]?[a-zA-Z][^>]*>?|<[!/?][^>]*>?/g;
const ATTR_VALUE = /("[^"]*"?|'[^']*'?)/g;

export function highlightHtml(src: string): SourceSegment[] {
  const out: SourceSegment[] = [];
  const push = (kind: SourceKind, text: string) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  let pos = 0;
  for (const m of src.matchAll(TOKEN)) {
    const at = m.index ?? 0;
    push('text', src.slice(pos, at));
    const tok = m[0];
    if (tok.startsWith('<!--')) {
      push('comment', tok);
    } else {
      let p = 0;
      for (const v of tok.matchAll(ATTR_VALUE)) {
        const vi = v.index ?? 0;
        push('tag', tok.slice(p, vi));
        push('value', v[0]);
        p = vi + v[0].length;
      }
      push('tag', tok.slice(p));
    }
    pos = at + tok.length;
  }
  push('text', src.slice(pos));
  return out;
}

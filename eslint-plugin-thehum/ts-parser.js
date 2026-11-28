// Minimal TypeScript-syntax parser for <script lang="ts"> blocks in .svelte files.
// typescript-eslint refuses to load on TypeScript 7, so this uses acorn with Svelte's
// TypeScript plugin instead. It parses syntax only: no type information.
import { Parser } from 'acorn';
import { tsPlugin } from '@sveltejs/acorn-typescript';

const TsParser = Parser.extend(tsPlugin());

/** Map an acorn lexeme to the ESTree/ESLint shape. */
function toLexeme(t, code) {
  const label = t.type.label;
  const kw = t.type.keyword;
  let type = 'Punctuator';
  if (label === 'name' || label === 'privateId') type = 'Identifier';
  else if (label === 'string') type = 'String';
  else if (label === 'num') type = 'Numeric';
  else if (label === 'regexp') type = 'RegularExpression';
  else if (label === 'template' || label === '`') type = 'Template';
  else if (kw === 'null') type = 'Null';
  else if (kw === 'true' || kw === 'false') type = 'Boolean';
  else if (kw) type = 'Keyword';
  return { type, value: code.slice(t.start, t.end), start: t.start, end: t.end, range: [t.start, t.end], loc: t.loc };
}

export function parse(code) {
  const tokens = [];
  const comments = [];
  const ast = TsParser.parse(code, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    locations: true,
    ranges: true,
    onToken: tokens,
    onComment: (block, text, start, end, startLoc, endLoc) =>
      comments.push({ type: block ? 'Block' : 'Line', value: text, start, end, range: [start, end], loc: { start: startLoc, end: endLoc } }),
  });
  ast.tokens = tokens.map((t) => toLexeme(t, code));
  ast.comments = comments;
  return ast;
}

export default { parse };

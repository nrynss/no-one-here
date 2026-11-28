/**
 * eslint-plugin-thehum
 * Enforces No One Here house rules:
 *   - no CSS framework imports
 *   - only approved fonts in the <style> blocks of .svelte files
 */

const BANNED_CSS_FRAMEWORKS = [
  'tailwindcss',
  'bootstrap',
  'bulma',
  'foundation',
  'uikit',
  'materialize',
  '@mui/material',
  '@chakra-ui/react',
  'antd',
];

const APPROVED_FONTS = ['VT323', 'Fixedsys Excelsior'];

/** @type {import('eslint').Rule.RuleModule} */
const noCssFrameworks = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow CSS framework imports',
    },
    schema: [],
  },
  create(context) {
    return {
      ImportDeclaration(node) {
        const src = node.source.value;
        if (BANNED_CSS_FRAMEWORKS.some((f) => src === f || src.startsWith(f + '/'))) {
          context.report({
            node,
            message: `CSS framework import '${src}' is not allowed in No One Here.`,
          });
        }
      },
    };
  },
};

// Generic keywords are allowed beside the named fonts.
const GENERIC_FAMILIES = ['monospace', 'sans-serif', 'serif', 'inherit', 'initial', 'unset'];
const ALLOWED_FAMILIES = new Set(
  [...APPROVED_FONTS, 'Courier New', 'Courier', 'Arial', 'Tahoma', 'Verdana', ...GENERIC_FAMILIES].map((f) => f.toLowerCase()),
);
// `font:` shorthand puts the family list after the size (and optional /line-height).
const SIZE_PREFIX = /^.*?\b\d*\.?\d+(?:px|em|rem|pt|%)(?:\/\S+)?\s+/;

/**
 * Returns the family names that are not approved in one <style> block's text.
 * shortcut: regex over the raw CSS, not a CSS parser. It does not see var(--x) values,
 * comments containing "font:", or fonts set from JS or in theme.css / index.html.
 */
export function unapprovedFamilies(css) {
  const bad = [];
  for (const m of css.matchAll(/(?<![\w-])(font-family|font)\s*:\s*([^;}]+)/g)) {
    let value = m[2].trim();
    if (m[1] === 'font') value = value.replace(SIZE_PREFIX, '');
    for (const raw of value.split(',')) {
      const name = raw.trim().replace(/^['"]|['"]$/g, '');
      if (name && !name.startsWith('var(') && !ALLOWED_FAMILIES.has(name.toLowerCase())) bad.push(name);
    }
  }
  return bad;
}

/** @type {import('eslint').Rule.RuleModule} */
const approvedFontsOnly = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Enforce the approved font list in <style> blocks of .svelte files',
    },
    schema: [],
  },
  create(context) {
    return {
      SvelteStyleElement(node) {
        for (const name of unapprovedFamilies(context.sourceCode.getText(node))) {
          context.report({
            node,
            message: `Font '${name}' is not in the approved list (design.md): ${[...ALLOWED_FAMILIES].join(', ')}.`,
          });
        }
      },
    };
  },
};

export default {
  meta: {
    name: 'eslint-plugin-thehum',
    version: '0.0.1',
  },
  rules: {
    'no-css-frameworks': noCssFrameworks,
    'approved-fonts-only': approvedFontsOnly,
  },
};

/**
 * eslint-plugin-thehum
 * Enforces No One Here house rules:
 *   - no CSS framework imports
 *   - only approved fonts (VT323, Fixedsys Excelsior) in .svelte files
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

/** @type {import('eslint').Rule.RuleModule} */
const approvedFontsOnly = {
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Enforce only approved fonts in .svelte files',
    },
    schema: [],
  },
  create(context) {
    const filename = context.filename ?? context.getFilename?.() ?? '';
    if (!filename.endsWith('.svelte')) return {};
    return {
      Literal(node) {
        const val = String(node.value);
        // Only check string literals that look like font-family values
        const looksLikeFont = APPROVED_FONTS.some((f) => val.includes(f));
        if (!looksLikeFont && val.match(/[A-Z][a-z]+ [A-Z][a-z]+/)) {
          context.report({
            node,
            message: `Font '${val}' is not in the approved list: ${APPROVED_FONTS.join(', ')}.`,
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

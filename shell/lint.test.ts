// Proves ESLint really parses and checks .svelte files with the house rules.
import { describe, expect, it } from 'vitest';
import { ESLint } from 'eslint';

const eslint = new ESLint({ cwd: process.cwd() });
const lint = async (src: string) => (await eslint.lintText(src, { filePath: 'shell/__fixture__.svelte' }))[0]!.messages;

describe('eslint on .svelte', () => {
  it('parses lang="ts" and passes a clean file', async () => {
    const m = await lint(
      `<script lang="ts">\n  interface P { a?: number }\n  let { a = 1 }: P = $props();\n</script>\n<p>{a}</p>\n<style>\n  p { font-family: 'VT323', 'Courier New', monospace; font: 14px 'VT323', monospace; }\n</style>\n`,
    );
    expect(m).toEqual([]);
  });

  it('errors on a banned CSS framework import', async () => {
    const m = await lint(`<script lang="ts">\n  import 'tailwindcss';\n</script>\n`);
    expect(m.map((x) => x.ruleId)).toContain('thehum/no-css-frameworks');
    expect(m[0]!.severity).toBe(2);
  });

  it('errors on an unapproved font in <style>', async () => {
    for (const css of [`p { font-family: 'Comic Sans MS', monospace; }`, `p { font: 12px/1.2 Papyrus, serif; }`]) {
      const m = await lint(`<p>x</p>\n<style>\n  ${css}\n</style>\n`);
      expect(m.map((x) => x.ruleId)).toContain('thehum/approved-fonts-only');
      expect(m.find((x) => x.ruleId === 'thehum/approved-fonts-only')!.severity).toBe(2);
    }
  });
});

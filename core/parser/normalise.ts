// Lowercase, trim, collapse whitespace, strip punctuation.
// Hyphens survive only between letters/digits, so codes like "086-971-314" stay intact.
export function normalise(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/(?<![\p{L}\p{N}])-|-(?![\p{L}\p{N}])/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

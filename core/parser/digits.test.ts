import { describe, expect, it } from 'vitest';
import { digitsOf, reportsGroup, stripDigits } from './digits.js';

describe('reportsGroup', () => {
  it.each([
    ['314', '314'],
    ['the group is 314.', '314'],
    ['3 1 4', '314'],
    ['three one four', '314'],
    ['three-one-four', '314'],
    ['Three, One, Four!', '314'],
    ['three fourteen', '314'],
    ['nine... seven... one...', '971'],
    ['nine seventy one', '971'],
    ['oh eight six', '086'],
    ['o eight six', '086'],
    ['zero eight six', '086'],
    ['eighty six', '086'],
    ['086', '086'],
    ['the fax says 3 1 4 and nothing else', '314'],
    ['314 971 086', '971'],
  ])('%s reports %s', (say, group) => {
    expect(reportsGroup(say, group)).toBe(true);
  });

  it.each([
    ['315', '314'],
    ['13 4', '314'],
    ['3141592', '314'],
    ['1314', '314'],
    ['three one four one five', '314'],
    ['no digits at all', '314'],
    ['', '314'],
    ['eighty seven', '086'],
    ['three one five', '314'],
  ])('%s does not report %s', (say, group) => {
    expect(reportsGroup(say, group)).toBe(false);
  });

  it('words that are keys of Object.prototype are not number words', () => {
    for (const w of ['constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty']) {
      expect(reportsGroup(`three one four ${w}`, '314'), w).toBe(true);
      expect(digitsOf(`twenty ${w}`), w).toEqual(['20']);
    }
  });

  it('a long digit dump is not a standalone group', () => {
    expect(digitsOf('3141592653589')).toEqual(['3141592653589']);
    expect(reportsGroup('3141592653589', '314')).toBe(false);
  });
});

describe('stripDigits', () => {
  it('cuts numerals and number words and keeps the rest of the line', () => {
    expect(stripDigits('the fax says 3 1 4 tonight')).toBe('the fax says tonight');
    expect(stripDigits('it is three-one-four, mate')).toBe('it is mate');
    expect(stripDigits('314-971 on the fax')).toBe('on the fax');
  });
});

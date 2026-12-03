import { describe, expect, it } from 'vitest';
import { generate } from '../case/generator.js';
import { dialDigits, slotCount } from './dial.js';

const desk = generate(0, 'night-desk');

describe('dialDigits is graph-driven', () => {
  it('Wakefield keeps nine slots, Night Desk has twelve', () => {
    expect(slotCount(generate(0))).toBe(9);
    expect(slotCount(desk)).toBe(12);
    expect(dialDigits(generate(0), [])).toHaveLength(9);
    expect(dialDigits(desk, [])).toHaveLength(12);
  });

  it('fills all twelve slots in relay-code order once all four are found', () => {
    expect(dialDigits(desk, desk.fragments.map((f) => f.id)).join('')).toBe('620158403977');
  });

  it('fills by clock position, not by order found (mail F4 can come before F3)', () => {
    const slot = (ids: string[]) => dialDigits(desk, ids).map((d) => d ?? '_').join('');
    expect(slot(['F4'])).toBe('___158______'); // the mail group sits in slot 2
    expect(slot(['F2', 'F4'])).toBe('620158______');
    expect(slot(['F4', 'F2', 'F1'])).toBe('620158403___');
    expect(slot(['F3'])).toBe('_________977'); // the archive group is last, however early it is found
  });
});

import { describe, expect, it } from 'vitest';
import { isDialCommand } from './dial-command.js';

describe('spoken DIAL command', () => {
  it.each([
    // dial and the mishearings seen on the live game
    'dial', 'Dial.', 'Dion.', 'Dyer.', 'Dio', 'Diel', 'dial them', 'Diol', 'Dyal', 'Dile', 'Die all', 'dye all', 'dial it', 'dial now', 'dial the number', 'uh dial',
    // call
    'call', 'Call.', 'call them', 'call it', 'col', 'caul', 'call now please',
    // ring
    'ring', 'Ring.', 'ring them', 'wring', 'ring it up',
    // connect
    'connect', 'Connect.', 'connect me', 'connect us', 'conect', 'connected',
  ])('%s presses DIAL', (t) => expect(isDialCommand(t)).toBe(true));

  it.each([
    'dinner', 'diner', 'deal', 'dialogue', 'dial tone', 'did you dial', 'i will dial the number later maybe', 'dyer straits',
    'called', 'calm', 'cold', 'call log', 'call me torch', 'ring of keys', 'bring', 'king', 'string', 'spring',
    'connection', 'connect the dots', 'disconnect', 'hello', 'who is this', 'them', 'me', '', '   ', 'no dial',
  ])('%s stays chat', (t) => expect(isDialCommand(t)).toBe(false));
});

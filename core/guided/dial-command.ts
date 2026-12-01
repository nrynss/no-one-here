import { normalise } from '../parser/normalise';

// A spoken DIAL command. The mic often mishears "dial" ("Dion.", "Dyer."), so a short alias list stands in for it.
// It matches the WHOLE line only (a verb, optionally followed by a short object such as "them" or "me"), so
// ordinary chat never triggers it. It decides nothing about progress: the caller presses DIAL only when the
// button is already ready, and it is used for microphone lines only. Typed text never goes through it.
// shortcut: a fixed list of mishearings seen from Moonshine tiny, extend it when the real mic shows new ones.

const VERBS = new Set([
  // dial
  'dials', 'dialed', 'dialled', 'dialing', 'dion', 'dyer', 'dio', 'diel', 'dial', 'diol', 'dyal', 'dile', 'dyle', 'diyal', 'dye all', 'die all', 'die al', 'dial all',
  // call
  'call', 'calls', 'col', 'caul', 'cal', 'kall', 'cull',
  // ring
  'ring', 'rings', 'wring', 'rin',
  // connect
  'connect', 'connects', 'connected', 'conect', 'connec', 'kinect',
]);

// Words allowed after the verb. "call them", "ring them", "connect me", "dial it", "dial now".
const OBJECTS = new Set(['them', 'it', 'him', 'her', 'me', 'us', 'now', 'please', 'up', 'in', 'the', 'number', 'line', 'code', 'relay', 'through']);

const FILLER = new Set(['uh', 'um', 'ok', 'okay', 'so', 'just', 'and']);

export function isDialCommand(heard: string): boolean {
  const words = normalise(heard).split(' ').filter((w) => w && !FILLER.has(w));
  if (words.length === 0 || words.length > 4) return false;
  // Two-word mishearings of "dial" ("die all") are tried first, then a single verb word.
  const two = words.slice(0, 2).join(' ');
  const rest = VERBS.has(two) ? words.slice(2) : VERBS.has(words[0]!) ? words.slice(1) : null;
  return rest !== null && rest.every((w) => OBJECTS.has(w));
}

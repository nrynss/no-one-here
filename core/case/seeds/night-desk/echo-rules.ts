import { makeEcho } from '../wakefield/echo-rules.js';

// Echo rules for Case NIGHT DESK (spec section 7, FA3). One class: the nouns of the desk. A swap
// ("check the fax" -> "check the phone") never touches a digit or a number word: no number word is in the list.
export const NIGHT_DESK_ECHO_CLASSES: Record<string, string[]> = {
  thing: ['fax', 'phone', 'mail', 'page', 'log', 'line', 'chair', 'desk'],
};

const night = makeEcho({
  classes: NIGHT_DESK_ECHO_CLASSES,
  weight: { thing: 3 },
  heavy: new Set(['fax', 'mail', 'phone', 'page', 'log']),
});

export const nightDeskEcho = night.echo;
export const nightDeskPickSubstantive = night.pickSubstantive;
export const nightDeskIsSensibleSwap = night.isSensibleSwap;

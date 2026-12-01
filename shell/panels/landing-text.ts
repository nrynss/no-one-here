// The landing page words. Plain on purpose: it must be clear before it is atmospheric.
// Rules: no clue, no digit of the relay code, no hint of the reveal, no real person or place.
// The size and the honesty lines follow README.md ("System requirements", "Honest limits"). landing.test.ts checks them.
export const LANDING = {
  title: 'NO ONE HERE',
  tagline: 'a 2001 investigation. read this once, then begin.',
  what:
    'You open an old chat archive. Someone answers. ' +
    'In 2001 an online community went quiet. The archive is all that is left of it. The people in it talk to you, ' +
    'and what they point you to leads to a relay code of nine digits. When you have all nine, you dial it. It is a horror game. ' +
    'Nothing in it is real.',
  steps: [
    'Type to the people in COMMS and press Enter. Say hi, or ask who it is. They answer one at a time, so wait for them to finish.',
    'When they send you something, press the button under their line (Open fax, Open archive). It is also in your INBOX, FAX and ARCHIVE. Need a nudge? Press [ NEED A HINT? ].',
    'Read what you opened, then tell them what it says. They only act on what you tell them.',
    'Each thing you tell them fills three digits in the DIALER. The code is three groups of three.',
    'When all three groups are in, a camera panel opens and you press DIAL. If you would rather talk than type, press [ MIC ] and speak. Then you can say dial, call, ring or connect instead of pressing DIAL.',
  ],
  needs: [
    'Chrome or Edge on a desktop or laptop, with WebGPU. Without it the game runs in archive mode, with written replies only.',
    'A first download of about 0.9 GB. Your browser keeps it after that.',
    'About 30 to 60 minutes. Sound on. Headphones are best.',
    'The microphone, your location and your camera are optional. Your browser asks first, and you can say no. Play stays the same. The camera shows your own picture in a small panel late in the story. Nothing is recorded or sent.',
  ],
  honest:
    'It runs in your browser tab. The code is written so that nothing you type, say or show leaves it. The game will act as if it knows where you are and who you are. ' +
    'Often it does not. The README says exactly what the code reads.',
  readmeUrl: 'https://github.com/nrynss/no-one-here#honest-limits',
  readmeLabel: 'README: what the game really reads',
} as const;

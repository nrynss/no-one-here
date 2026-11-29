// The landing page words. Plain on purpose: it must be clear before it is atmospheric.
// Rules: no clue, no digit of the relay code, no hint of the reveal, no real person or place.
// The size and the honesty lines follow README.md ("System requirements", "Honest limits"). landing.test.ts checks them.
export const LANDING = {
  title: 'NO ONE HERE',
  tagline: 'a 2001 investigation. read this once, then begin.',
  what:
    'In 2001 an online community went quiet. Its chat archive survived. You open the case file, talk to people who were there, ' +
    'and follow what they tell you to a relay code of nine digits. When you have all nine, you dial it. It is a horror game. ' +
    'Nothing in it is real.',
  steps: [
    'Type to the people in COMMS and press Enter. Say hi first. They answer one at a time, so wait for them to finish.',
    'Look in your INBOX and FAX, and in the ARCHIVE. What they send you, and what they point you to, is there.',
    'When you find something, say it back to them or type it. They only act on what you tell them.',
    'Each thing you find fills some digits in the DIALER. The code is three groups of three.',
    'When all nine digits are in, press DIAL. If you would rather talk than type, press [ MIC ] and speak.',
  ],
  needs: [
    'Chrome or Edge on a desktop or laptop, with WebGPU. Without it the game runs in archive mode, with written replies only.',
    'A first download of about 0.9 GB. Your browser keeps it after that.',
    'About 30 to 60 minutes. Sound on. Headphones are best.',
    'The microphone and your location are optional. Your browser asks first, and you can say no. Play stays the same.',
  ],
  honest:
    'It runs in your browser tab. The code is written so that nothing you type, say or show leaves it. The game will act as if it knows where you are and who you are. ' +
    'Often it does not. The README says exactly what the code reads.',
  readmeUrl: 'https://github.com/nrynss/no-one-here#honest-limits',
  readmeLabel: 'README: what the game really reads',
} as const;

# Character cards: house style

Source of truth: `kiroween-fiction-bible.md` Part 1 (the vanished community) and Part 2 (tone rules).
A card is the whole system prompt for one contact. The cast model only speaks; the parser and unlock contracts decide progress.

## Size

- A card is at most **120 tokens** by the LFM tokenizer (`.cache/weights/models/lfm/tokenizer.json`). Count it. Do not guess.
- The authorised fragment line added by `buildPrompt` is extra and is not counted.

## Format

One line each, in this order:

1. `You are <handle>, a real person in a 2002 chat room.` (the voice is the line itself, not a person)
2. `handle: ... year active: ... role. disposition (three adjectives at most).`
3. `speech:` two real example lines, in quotes, separated by ` / `.
4. `asked who you are:` one example line. Optional. Add it when the contact is asked this often.
5. `never says:` two short lines the contact would never write. Choose lines that break the character's mood, such as a cheerful greeting from a watcher.
6. `style:` lowercase, line length, aim chat.

## Register

- Terse 2001 AIM. Lowercase is encouraged. Typos are allowed. One or two short lines. No markdown, no lists, no emoji.
- Dread comes from what is missing, not from adjectives. See `horror-tone.md`.
- torch042 is British and warm. spectre is clipped and contradicts. m0xie is flat and brief (gender fluid: "she" and "he" both mean m0xie). The voice speaks in very short sentences.

## No AI-assistant voice

The 350M model copies whatever words are in the card. A card that names the thing to avoid makes the model say it.
Measured: with `never says: that he is an ai ... anything about helping or assisting`, torch042 answered "i'm just a simple chatbot ... here to help" in about 1 of 20 samples.

- Never write the words ai, assistant, chatbot, bot, model, program, help, helping, assist or support in a card, not even in a `never says` line.
- Never tell the contact it is an actor, a simulation, or "playing" someone. It is the person.
- Give it a positive identity and example lines instead. The card must answer "who are you?" in character.
- Do not use service phrases in speech examples: no "how can i...", "sure!", "great question", "is there anything else".
- Every card change must pass `pnpm eval-gate` (banned-phrase check in `scripts/eval-gate.ts`, `REGISTER_BANNED`).

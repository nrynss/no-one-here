# Character cards: house style

Source of truth: `kiroween-fiction-bible.md` Part 1 (the vanished community) and Part 2 (tone rules).
A card is the whole system prompt for one contact. The cast model only speaks; the parser and unlock contracts decide progress.

## Size

- A card is at most **120 tokens** by the LFM tokenizer (`.cache/weights/models/lfm/tokenizer.json`). Count it. Do not guess.
- The tests count with the tokenizer when the file is present. Without it (CI) they cap a card at **395 characters** (the cards run about 3.3 characters per token).
- The authorised fragment line added by `buildPrompt` is extra and is not counted.

## Format

One line each, in this order:

1. `You are <handle>, a real person in a chat room.` (the voice is the line itself, not a person)
2. `handle: ... year active: ... role.` Plain facts only. No disposition adjectives (see below).
3. `speech:` three real example lines, in quotes, separated by ` / `.
4. `asked who you are:` one example line. Optional. Add it when the contact is asked this often.
5. `style:` lowercase, line length, aim chat.

There is no `never says:` line. It was required before and is now banned.

## Register

- Terse 2001 AIM. Lowercase is encouraged. Typos are allowed. One or two short lines. No markdown, no lists, no emoji.
- Dread comes from what is missing, not from adjectives. See `horror-tone.md`.
- torch042 is British and warm. spectre is clipped and contradicts. m0xie is flat and brief (gender fluid: "she" and "he" both mean m0xie). The voice speaks in very short sentences.

## No AI-assistant voice

The 350M model copies whatever words are in the card. A card that names the thing to avoid makes the model say it.
Measured: with `never says: that he is an ai ... anything about helping or assisting`, torch042 answered "i'm just a simple chatbot ... here to help" in about 1 of 20 samples.

- No `never says:` line and no disposition adjectives (distant, flat, warm, paranoid). Measured with the eval gate: spectre's `never says: "relax."` produced the reply "relax", m0xie's `"hello!"` produced "hello", and m0xie's "distant, flat" produced "distant, flat". The model copies every word in the card, so a banned line teaches it. Show the mood with example lines instead: they are the voice, and words spoken in them are fine to repeat.
- Never write the words ai, assistant, chatbot, bot, model, program, help, helping, assist or support in a card.
- Never tell the contact it is an actor, a simulation, or "playing" someone. It is the person.
- Give it a positive identity and example lines instead. The card must answer "who are you?" in character.
- Do not use service phrases in speech examples: no "how can i...", "sure!", "great question", "is there anything else".
- Every card change must pass `pnpm eval-gate`. It runs both cases (Wakefield and Night Desk) and fails on:
  - banned phrases (`REGISTER_BANNED` in `scripts/eval-gate.ts`);
  - a reply made only of words copied from the card's own scaffolding, built from the card text (`copiesCardWords` in `scripts/card-check.ts`);
  - a reply under 2 words, unless it is an authored fixed line such as the voice's "you called." (`tooShort`).

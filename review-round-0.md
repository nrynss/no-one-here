# Plan Review — Round 0

**G7 is XL and must not be one item.** Tasks 7.2–7.7 span ONNX init, a hand-written generation loop, KV-cache, the d1 rung, and a Playwright eval gate. That is four sequential deliverables with hard internal dependencies (loop before d1 before eval). One PR gate for all of them is unverifiable mid-work.

**G7 acceptance cannot run in CI.** `pnpm eval-gate` requires local WebGPU (Chrome, RTX/M2). The gate for group 7 is a local-only script; CI never runs it. `eval-report.json` committed as evidence is the right mitigation — name that explicitly in the acceptance condition.

**G10.4 owns `shell/audio/TelephoneFilter.ts`; G8.4 also creates it.** Two workers will produce the same file. One group must own it; the other depends on it.

**G13 has no code dependency chain stated.** Hooks in 13.4–13.7 reference `pnpm solve`, `pnpm test --grep protocol`, and `scripts/check-hashes.ts`. `check-hashes.ts` is never tasked — it must be added to G7 or G15.

**G14.6 produces a binary artefact (`voicemail-f2.mp3`) that requires Kokoro to be working.** It must sequence after G8 passes, but the plan shows G14 sequencing only after G13.

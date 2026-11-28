# Hook: no network on shell edit

- Trigger: save any file under `shell/`.
- Action: `pnpm test shell/ scripts/off-origin.test.ts`.
- Why not `--grep no-network`: `--grep` is ignored by vitest run. `-t no-network` matches one test only (the archive CSP).
- Machine form: `no-network-on-shell-edit.kiro.hook`.

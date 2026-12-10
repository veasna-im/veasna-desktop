# Instructions for AI coding agents

Read veasna-core's AGENTS.md as well: its six rules apply here too. They cover the protocol as
source of truth, clean-room code, test vectors, crypto, no secrets, and compatibility.

## Specific to the desktop app

1. **The UI has no protocol logic.** No crypto, no envelope building, no direct networking. Call a
   Tauri command that wraps `veasna_core::api`. If a command is missing, add it to the core first.
2. **Never show or log secrets.** The 24 words appear only on the backup screen, behind a warning.
   Never send them to the clipboard without asking, and never log them.
3. **Accessibility is required.** Every control needs a label, keyboard access and visible focus.
   Test at 200 % zoom and with a screen reader (VoiceOver or NVDA).
4. **Plain-language copy.** Write short sentences that say what happened and what to do. No
   jargon such as "envelope", "CEK" or "relay mailbox" in the UI.
5. **Tauri security.** Keep the CSP strict: no remote scripts, and a deny-by-default capability
   list. Open links in the system browser only after the user clicks them.

## Commands

```bash
npm run lint && npm run typecheck && npm test
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
```

## Pull requests

Include screenshots of every UI change, in light and dark mode. Say which parts an AI wrote or
helped with.

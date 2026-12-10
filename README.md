# veasna-desktop

**Veasna Messenger Lite for Windows, macOS and Linux.** A private, serverless messenger: your
computer talks straight to your contacts' devices. Built on
[veasna-core](https://github.com/veasna-im/veasna-core).

> **Status: design stage.** The app starts at milestone M4 of the
> [core roadmap](https://github.com/veasna-im/veasna-core/blob/main/ROADMAP.md). Until then, this
> repo holds the UI plan and design rules.

## Stack

| Layer | Choice |
|---|---|
| Shell | Tauri 2 (Rust) |
| UI | SolidJS + TypeScript, Vite |
| Engine | veasna-core, called directly from Tauri commands |
| App id | `im.veasna.lite` (so it installs side by side with other Veasna apps) |

## Screens in v0.1

1. **Welcome:** create an identity, or restore one from 24 words, or link to your phone by QR code.
2. **Back up your 24 words:** show them, then check two of them.
3. **Chats:** the chat list, a chat, attachments, replies, edits, reactions, read ticks.
4. **Contacts:** add by link, QR code or 8-digit code; requests; safety numbers.
5. **Devices:** linked devices, link a new one, remove one.
6. **Settings:** profile, relays (and the plain iroh fallback, off by default), notifications,
   app lock.

## Design rules

- WCAG 2.2 AA: keyboard reachable, visible focus, 4.5:1 contrast, works at 200 % zoom.
- Plain words. Say what happened and what to do next, never error codes.
- Same Veasna mark, with a **Lite** wordmark (see `brand/`).
- The UI never holds keys or message logic. It renders what the core returns.

## Build (once code lands)

```bash
npm install
npm run tauri dev
npm run tauri build
```

## Contributing

Read [AGENTS.md](AGENTS.md), then veasna-core's
[CONTRIBUTING.md](https://github.com/veasna-im/veasna-core/blob/main/CONTRIBUTING.md). The same
rules apply here. MIT licensed, see [LICENSE](LICENSE). The names and logo are covered by
[TRADEMARKS.md](TRADEMARKS.md).

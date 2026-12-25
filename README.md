# veasna-desktop

**Veasna Messenger Lite for Windows, macOS and Linux.** A private, serverless messenger: your
computer talks straight to your contacts' devices. Built on
[veasna-core](https://github.com/veasna-im/veasna-core).

> **Status: test builds.** You can create or restore an account, add contacts with an 8-digit
> pairing code, a QR code or a link, try it with the test contact Jassica, chat, send files and
> pictures, and get messages that arrived while you were offline. Linking devices, notifications
> and signed installers come next (milestone M4 of the
> [core roadmap](https://github.com/veasna-im/veasna-core/blob/main/ROADMAP.md)).

<p>
  <img src="docs/screenshots/chat-light.png" width="420" alt="A chat in light mode: a photo, a reply and delivered ticks">
  <img src="docs/screenshots/chat-dark.png" width="420" alt="The same chat in dark mode">
</p>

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

## Download a test build

Builds for Windows, macOS and Linux are on the [releases page](https://github.com/veasna-im/veasna-desktop/releases). The Mac app is signed and notarized by Apple. The Windows installer isn't signed yet; each release says how to open it anyway (see [Code signing policy](#code-signing-policy)). The version is `0.0.N`, where N goes up by 1 with every merge to `main` (`scripts/version.sh`); the app shows it in Settings → About. To publish one, run the **Release** workflow by hand on `main`: it builds `main` as release `v0.0.N`. Nobody edits the version in a change: the files stay at `0.0.0` and the build stamps them (`scripts/stamp-version.sh`).

## Code signing policy

We are applying for free Windows code signing: provided by [SignPath.io](https://signpath.io/),
certificate by [SignPath Foundation](https://signpath.org/). Until that is approved, the Windows
installer is unsigned. [CODE_SIGNING.md](CODE_SIGNING.md) says what gets signed, who approves it
and what the app sends over the network.

## Build

You need Rust (stable), Node.js 22 or later, and the
[Tauri system libraries](https://tauri.app/start/prerequisites/) for your OS.

```bash
npm install
npm run tauri dev      # run with live reload
npm run tauri build    # make an installer for this computer
```

### Relays

A build needs no relay setup. veasna-core has the current signed relay list built in (PROTOCOL §10
there), and the app fetches newer ones by itself. When none of those relays can be reached, it uses
the public iroh relays. Lists are only used when the official key signed them.

`VEASNA_RELAY_LIST_URLS` (comma-separated `https://…/relays.json`) names more places to fetch the
list from. It is read at build time, and the same variable at run time overrides it.

Checks, the same as CI:

```bash
npm run lint && npm run typecheck && npm test
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

### Where your data lives

- Your account and messages are in `account.db` in the app's data folder, encrypted with SQLCipher.
- The key to that database is kept in the system keychain (macOS Keychain, Windows Credential
  Manager, the Secret Service on Linux). On a computer without one, it goes in `db.key` next to the
  database, readable only by your user, and Settings says so.
- `settings.json` holds the connection settings. Nothing secret.

To run a second, separate copy on one computer (for testing), give it its own folder:
`VEASNA_DATA=/some/folder npm run tauri dev`.

### How it's built

- `src-tauri/`: the Rust side. Each Tauri command is a thin wrapper over `veasna-core`, and errors
  come back as plain sentences. The window gets live changes as `core` events.
- `src/`: the SolidJS window. It holds no keys and no protocol logic.
- The window may only listen to events and open the file dialogs (`src-tauri/capabilities/`); the
  content security policy allows no remote code.

## Contributing

Read [AGENTS.md](AGENTS.md), then veasna-core's
[CONTRIBUTING.md](https://github.com/veasna-im/veasna-core/blob/main/CONTRIBUTING.md). The same
rules apply here. MIT licensed, see [LICENSE](LICENSE). The names and logo are covered by
[TRADEMARKS.md](TRADEMARKS.md).

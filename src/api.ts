// The engine's commands (src-tauri/src/lib.rs). The window only renders what they return.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type ContactState = "requested_out" | "requested_in" | "approved" | "blocked";

export interface FileInfo {
  file_name: string;
  mime_type: string;
  size: number;
  sha256_hex: string;
  available: boolean;
  multi_part: boolean;
}

export interface Message {
  id: number;
  env_id: string;
  random_id: number;
  outgoing: boolean;
  hlc_ms: number;
  text: string;
  reply_to_id: number | null;
  edited: boolean;
  deleted: boolean;
  delivered: boolean;
  /** [emoji, sender root hex] */
  reactions: [string, string][];
  file: FileInfo | null;
}

export interface Contact {
  root_hex: string;
  name: string;
  state: ContactState;
  note: string;
  fingerprint: string;
  safety_number: string;
  last: Message | null;
}

export interface Status {
  account: boolean;
  open: boolean;
  name: string;
  fingerprint: string;
  backed_up: boolean;
  key_home: "keychain" | "file" | null;
}

export interface Settings {
  relays: string[];
  mailboxes: string[];
  lan: boolean;
  backed_up: boolean;
}

export interface Connection {
  /** Connected to a relay: contacts on other networks can reach this computer. */
  online: boolean;
  home_relay: string | null;
  relays: number;
  /** Relays holding messages while this computer is offline, with a live session. */
  mailboxes: number;
  /** Messages and requests not delivered yet. */
  waiting: number;
  relay_list_seq: number | null;
}

export type LoopbackState = "add" | "pending" | "contact" | "blocked" | "own";

export interface CoreEvent {
  /** `paired` / `pair_failed`: the code this device showed was used, or ran out. */
  kind: "request" | "accepted" | "message" | "updated" | "file" | "refresh" | "paired" | "pair_failed";
  contact_hex: string;
  id: number;
}

/** Errors come back as plain sentences. */
export function errorText(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : "Something went wrong.";
}

export const api = {
  status: () => invoke<Status>("status"),
  openAccount: () => invoke<void>("open_account"),
  createAccount: (name: string) => invoke<string[]>("create_account", { name }),
  restoreAccount: (name: string, phrase: string) => invoke<void>("restore_account", { name, phrase }),
  accountWords: () => invoke<string[]>("account_words"),
  confirmBackup: () => invoke<void>("confirm_backup"),
  contacts: () => invoke<Contact[]>("contacts"),
  myLink: () => invoke<string>("my_link"),
  connection: () => invoke<Connection | null>("connection"),
  addContact: (link: string, note: string) => invoke<string>("add_contact", { link, note }),
  /** My contact link as an SVG QR code. */
  myQr: () => invoke<string>("my_qr"),
  /** The text of the QR code in a picture file. */
  scanPicture: (path: string) => invoke<string>("scan_picture", { path }),
  /** Makes an 8-digit pairing code; the result comes as a `paired` or `pair_failed` event. */
  pairShow: () => invoke<string>("pair_show"),
  pairCancel: () => invoke<void>("pair_cancel"),
  /** Pairs with the other device's code. Returns the new contact. */
  pairJoin: (code: string) => invoke<string>("pair_join", { code }),
  loopbackState: () => invoke<LoopbackState>("loopback_state"),
  addLoopback: () => invoke<string>("add_loopback"),
  acceptContact: (rootHex: string) => invoke<void>("accept_contact", { rootHex }),
  blockContact: (rootHex: string) => invoke<void>("block_contact", { rootHex }),
  messages: (rootHex: string, limit = 200) => invoke<Message[]>("messages", { rootHex, limit }),
  sendText: (rootHex: string, text: string, replyTo: number | null) =>
    invoke<Message>("send_text", { rootHex, text, replyTo }),
  editText: (rootHex: string, envId: string, text: string) => invoke<void>("edit_text", { rootHex, envId, text }),
  deleteMessage: (rootHex: string, envId: string) => invoke<void>("delete_message", { rootHex, envId }),
  react: (rootHex: string, envId: string, emoji: string) => invoke<void>("react", { rootHex, envId, emoji }),
  sendFile: (rootHex: string, path: string) => invoke<Message>("send_file", { rootHex, path }),
  saveFile: (messageId: number, path: string) => invoke<void>("save_file", { messageId, path }),
  picture: (messageId: number) => invoke<string | null>("picture", { messageId }),
  getSettings: () => invoke<Settings>("get_settings"),
  setSettings: (settings: Settings) => invoke<void>("set_settings", { settings }),
  onEvent: (f: (e: CoreEvent) => void): Promise<UnlistenFn> => listen<CoreEvent>("core", (e) => f(e.payload)),
  /** Why the code this device showed didn't work, in plain words. */
  onPairError: (f: (why: string) => void): Promise<UnlistenFn> => listen<string>("pair_error", (e) => f(e.payload)),
};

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

export interface SearchHit {
  root_hex: string;
  name: string;
  message: Message;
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
  /** The other side read it (outgoing messages). */
  read: boolean;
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
  /** Their messages you haven't read yet. */
  unread: number;
  /** Changes whenever their picture does; null when they have none. */
  avatar: string | null;
  /** Honour badge bits (see lib/badges.ts). */
  badges: number;
  last: Message | null;
}

export interface Reputation {
  score: number;
  level: number;
  level_name: string;
  /** Without the @@; empty when they have none yet. */
  username: string;
  witnesses: number;
  issued_at_ms: number;
  expires_at_ms: number;
}

export type EndorseState =
  | { state: "not_contact" }
  | { state: "too_soon"; from_ms: number }
  | { state: "done" }
  | { state: "need_trusted" }
  | { state: "yes" };

export interface Standing {
  score: number;
  level: number;
  endorsements_left: number | null;
  can_endorse: boolean;
  name: string | null;
  /** "first", "change", "repick" or "" when you can't pick a name now. */
  may_pick: string;
}

export interface ReceivedEndorsement {
  root_hex: string;
  name: string;
  reason: string;
  issued_ms: number;
}

export interface Person {
  root_hex: string;
  name: string;
  own: boolean;
  fingerprint: string;
  safety_number: string;
  badges: number;
  avatar: string | null;
  avatar_ready: boolean;
  reputation: Reputation | null;
  profile_updated_ms: number;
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
  /** Show new messages and contact requests while the window is in the background. */
  notify: boolean;
  /** Put the message text in those notifications. */
  notify_text: boolean;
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

export interface OwnDevice {
  /** The device's signing key, hex. */
  id: string;
  /** What it was called when it was linked from this computer, if known. */
  name: string;
  this: boolean;
  since_ms: number;
}

/** The 4 emoji both devices show while linking, and their names for screen readers. */
export interface LinkCheck {
  emoji: string[];
  names: string[];
}

export interface LinkAsk {
  device_name: string;
  check: LinkCheck;
}

export interface LinkShow {
  /** The 8 digits, or the veasna://link/… text of the QR code. */
  code: string;
  qr_svg: string | null;
}

export interface LinkEvent {
  kind: "check" | "linked" | "failed";
  check: LinkCheck | null;
  error: string;
}

export type LoopbackState = "add" | "pending" | "contact" | "blocked" | "own";

export interface CoreEvent {
  /** `paired` / `pair_failed`: the code this device showed was used, or ran out. */
  kind:
    | "request"
    | "accepted"
    | "message"
    | "updated"
    | "file"
    | "read"
    | "profile"
    | "badges"
    | "refresh"
    | "devices"
    | "paired"
    | "pair_failed";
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
  /** The devices of this account. */
  ownDevices: () => invoke<OwnDevice[]>("own_devices"),
  /** Joins the code a new device shows; returns who asks and the check. */
  linkJoin: (code: string) => invoke<LinkAsk>("link_join", { code }),
  linkApprove: () => invoke<void>("link_approve"),
  linkDecline: () => invoke<void>("link_decline"),
  /** No account here yet: show a code for a device that has one. Results come as `link` events. */
  linkNewShow: (qr: boolean) => invoke<LinkShow>("link_new_show", { qr }),
  linkNewCancel: () => invoke<void>("link_new_cancel"),
  onLink: (f: (e: LinkEvent) => void): Promise<UnlistenFn> => listen<LinkEvent>("link", (e) => f(e.payload)),
  loopbackState: () => invoke<LoopbackState>("loopback_state"),
  addLoopback: () => invoke<string>("add_loopback"),
  acceptContact: (rootHex: string) => invoke<void>("accept_contact", { rootHex }),
  blockContact: (rootHex: string) => invoke<void>("block_contact", { rootHex }),
  /** They stop being a contact and may ask again. */
  unblockContact: (rootHex: string) => invoke<void>("unblock_contact", { rootHex }),
  /** Messages with these words, in every chat, newest first. */
  search: (query: string) => invoke<SearchHit[]>("search", { query }),
  messages: (rootHex: string, limit = 200) => invoke<Message[]>("messages", { rootHex, limit }),
  sendText: (rootHex: string, text: string, replyTo: number | null) =>
    invoke<Message>("send_text", { rootHex, text, replyTo }),
  editText: (rootHex: string, envId: string, text: string) => invoke<void>("edit_text", { rootHex, envId, text }),
  deleteMessage: (rootHex: string, envId: string) => invoke<void>("delete_message", { rootHex, envId }),
  react: (rootHex: string, envId: string, emoji: string) => invoke<void>("react", { rootHex, envId, emoji }),
  sendFile: (rootHex: string, path: string) => invoke<Message>("send_file", { rootHex, path }),
  saveFile: (messageId: number, path: string) => invoke<void>("save_file", { messageId, path }),
  picture: (messageId: number) => invoke<string | null>("picture", { messageId }),
  /** Call while the chat is on screen and the window visible. */
  markRead: (rootHex: string) => invoke<void>("mark_read", { rootHex }),
  /** Sends a message (its text or file) on to these contacts. Returns how many got it. */
  forward: (messageId: number, to: string[]) => invoke<number>("forward", { messageId, to }),
  /** A contact's profile view; an empty root means yourself. */
  person: (rootHex: string) => invoke<Person>("person", { rootHex }),
  /** Same, after asking a relay for the latest reputation and badges. */
  refreshPerson: (rootHex: string) => invoke<Person>("refresh_person", { rootHex }),
  /** Whether Endorse can be offered for a contact. */
  endorseState: (rootHex: string) => invoke<EndorseState>("endorse_state", { rootHex }),
  /** Endorses a contact; a relay takes it first. */
  endorse: (rootHex: string, reason: string) => invoke<void>("endorse", { rootHex, reason }),
  /** Your standing, from a relay. */
  repStanding: () => invoke<Standing>("rep_standing"),
  /** Endorsements you received. */
  endorsements: () => invoke<ReceivedEndorsement[]>("endorsements"),
  /** Why a @@name can't be asked for at a level, or "" when it can. */
  nameProblem: (name: string, level: number) => invoke<string>("name_problem", { name, level }),
  /** Asks for your @@name. Returns it. */
  pickName: (name: string) => invoke<string>("pick_name", { name }),
  /** A picture as a data URL, if it is on this computer; an empty root means yours. */
  avatar: (rootHex: string) => invoke<string | null>("avatar", { rootHex }),
  /** `picture`: a file path to use, or "" to keep the current one. */
  setProfile: (name: string, picture: string, remove: boolean) =>
    invoke<Person>("set_profile", { name, picture, remove }),
  getSettings: () => invoke<Settings>("get_settings"),
  setSettings: (settings: Settings) => invoke<void>("set_settings", { settings }),
  setNotify: (notify: boolean, notifyText: boolean) => invoke<void>("set_notify", { notify, notifyText }),
  onEvent: (f: (e: CoreEvent) => void): Promise<UnlistenFn> => listen<CoreEvent>("core", (e) => f(e.payload)),
  /** Why the code this device showed didn't work, in plain words. */
  onPairError: (f: (why: string) => void): Promise<UnlistenFn> => listen<string>("pair_error", (e) => f(e.payload)),
};

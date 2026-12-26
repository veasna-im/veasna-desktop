import type { ContactStatus } from "./lib/status";
// The engine's commands (src-tauri/src/lib.rs). The window only renders what they return.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { PqStatus } from "./lib/pq";

/** A device on this network that takes Quick Drops from this computer (PROTOCOL §6.5). */
export interface NearbyDevice {
  device_hex: string;
  root_hex: string;
  /** Its own name, or "" until it answered. */
  device_name: string;
  /** One of your devices (else a contact's). */
  own: boolean;
}

export type DropState = "waiting" | "sending" | "receiving" | "done" | "declined" | "failed";

/** One Quick Drop, sent or taken. */
export interface Drop {
  id: string;
  incoming: boolean;
  own: boolean;
  root_hex: string;
  device_name: string;
  names: string[];
  files: number;
  total: number;
  state: DropState;
  reason: string;
  saved_to: string[];
  at_ms: number;
}

export interface DropEvent {
  kind: "devices" | "progress" | "finished";
  id: string;
  done: number;
  total: number;
  drop: Drop | null;
}

/** Someone on Nearby (PROTOCOL §6.6). */
export interface NearbyPerson {
  key_hex: string;
  name: string;
  emoji: string;
  /** new: nothing yet; waiting: you waved; asked: they waved; open: chatting. */
  status: "new" | "waiting" | "asked" | "open";
  here: boolean;
  wave_text: string;
  last_text: string;
  last_ms: number;
  unread: number;
  they_offer_contact: boolean;
  i_offered_contact: boolean;
  shake_at_ms?: number | null;
  shake_match: boolean;
}

export interface NearbyState {
  on: boolean;
  name: string;
  emoji: string;
  visible_until_ms: number;
  my_shake_at_ms?: number | null;
  people: NearbyPerson[];
  more_waiting: number;
}

export interface NearbyMessage {
  id: string;
  mine: boolean;
  text: string;
  at_ms: number;
}

export type ContactState = "requested_out" | "requested_in" | "approved" | "blocked";

export interface FileInfo {
  file_name: string;
  mime_type: string;
  size: number;
  sha256_hex: string;
  available: boolean;
  multi_part: boolean;
  /** Parts on this device and in all (1 and 1 for a file up to 32 MB). */
  parts_here?: number;
  parts_total?: number;
  /** A photo's or video's size, length and tiny picture, before the file is here (PROTOCOL §5.4). */
  preview?: FilePreview | null;
}

export interface FilePreview {
  width?: number | null;
  height?: number | null;
  duration_ms?: number | null;
  /** A tiny JPEG, base64. */
  thumb_b64?: string | null;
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
  /** A voice message: its file is the recording (PROTOCOL §5.1). */
  voice: { duration_ms: number; waveform: number[] } | null;
  /** Played: by the contact (our message) or by us on any device (theirs). */
  listened: boolean;
  /** Who sent it; in a group, any member. */
  sender_hex: string;
  /** The name the sender put on it (for group members who aren't your contacts). */
  sender_name: string;
  /** The `id` of the album's first item for a photo or video in an album, else 0 (PROTOCOL §5.2). */
  album_id?: number;
  /** A sticker message (PROTOCOL §5.6); `text` is its emoji, shown until the file is here. */
  sticker?: Sticker | null;
}

/** A sticker reference (PROTOCOL §5.6): one file in a pack, named by its SHA-256. */
export interface Sticker {
  /** `builtin`, `server:<host>` or `p2p:<root hex>`. */
  src: string;
  pack: string;
  id: string;
  sha256: string;
  size: number;
  w: number;
  h: number;
  emoji: string;
  kind?: string;
  relays?: string[];
}

export interface GroupMember {
  root_hex: string;
  name: string;
  me: boolean;
  /** One of your contacts. */
  contact: boolean;
  /** An admin of the group (PROTOCOL §4.8.7). */
  admin: boolean;
  /** Their app supports group admins. */
  supports_admin: boolean;
  /** Their app also supports the owner rules (`group_admin_v2`): Remove admin, Make owner. */
  supports_admin_v2: boolean;
  /** The group's owner (§4.8.7). */
  owner: boolean;
  /** Their place in the order of joining, from 0. */
  joined: number;
  /** When they last signed anything this computer got (their clock), 0 when never. */
  heard_ms: number;
}

/** A group chat (PROTOCOL §4.8). Its uid_hex stands wherever a chat takes a contact's root. */
export interface Group {
  uid_hex: string;
  title: string;
  epoch: number;
  members: GroupMember[];
  /** You left: the history stays, nothing is sent or received. */
  left: boolean;
  /** An admin took you out (also `left`). */
  removed: boolean;
  /** Admins' roots. Empty: a group without admins, which every member may change. */
  admins: string[];
  /** You are an admin. */
  i_admin: boolean;
  /** Every member's app supports admins: only then are admin tools and invites shown. */
  all_support_admin: boolean;
  /** Every member's app supports the owner rules: Remove admin, Step down, Make owner, Claim back. */
  all_support_admin_v2: boolean;
  /** The owner's root (§4.8.7); empty in a group without admins. */
  owner_hex: string;
  /** You are the owner: only you remove admins and hand the group on. */
  i_owner: boolean;
  /** The owner the members replaced while they were away (§4.8.7.1); empty when none. */
  prev_owner_hex: string;
  /** Until when (ms) the replaced owner may claim the group back; 0 when nobody was replaced. */
  succession_until_ms: number;
  /** The members replaced you while you were away, and you may claim the group back. */
  can_claim_back: boolean;
  /** The owner hasn't been heard from for 30 days: the members' apps are choosing a new one. */
  owner_away: boolean;
  /** The last change that was refused, in plain words; empty when none. */
  notice: string;
  last: Message | null;
  unread: number;
  updated_ms: number;
  /** Notifications are muted until then (ms); 0 or a time passed: not muted (PROTOCOL §7.1.2). */
  muted_until_ms: number;
}

/** An invite into a group, waiting for your answer (PROTOCOL §4.8.8). */
export interface GroupInvite {
  group_hex: string;
  title: string;
  from_hex: string;
  from_name: string;
  members: string[];
  admins: string[];
  received_ms: number;
  expires_ms: number;
}

/** The most people in a group, you included. */
export const MAX_GROUP = 50;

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
  /** Notifications are muted until then (ms); 0 or a time passed: not muted (PROTOCOL §7.1.2). */
  muted_until_ms: number;
  /** Set when this chat is a group: the list shows groups and contacts together. */
  group?: Group;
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

/** A @@name certificate held here. */
export interface NameCert {
  name: string;
  /** Relays and members who vouch for it, besides the relay that issued it. */
  witnesses: number;
  /** The name may be shown. */
  shown: boolean;
}

/** One person in the member directory. */
export interface DirEntry {
  root_hex: string;
  /** Without the @@. */
  name: string;
  level: number;
  level_name: string;
  display: string;
  thumb_sha: string;
  in_contacts: boolean;
}

export interface DirSettings {
  by_display: boolean;
  photo: boolean;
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
  /** Quantum-safe key wraps to their devices (PROTOCOL §2.4); empty for yourself. */
  pq_status: PqStatus;
  pq_devices: number;
}

export interface Status {
  account: boolean;
  open: boolean;
  name: string;
  fingerprint: string;
  backed_up: boolean;
  key_home: "keychain" | "file" | null;
  /** Another device removed this computer from the account; it stays closed. */
  removed: boolean;
}

export interface ProfileView {
  id: string;
  name: string;
  fingerprint: string;
  active: boolean;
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
  /** Where Quick Drops are saved; "" for Downloads. */
  drop_folder?: string;
}

export interface TransferEvent {
  sha256_hex: string;
  direction: "send" | "receive";
  done: number;
  total: number;
  bytes_per_sec: number;
  state: "active" | "done" | "cancelled" | "failed";
}

export interface LinkPreview {
  url: string;
  domain: string;
  title: string;
  description: string;
  site_name: string;
  /** A small JPEG as a data URL, when the site offers a picture. */
  image: string | null;
  /** A video page: the card shows a play button. */
  video: boolean;
}

export interface StagedFileInfo {
  path: string;
  name: string;
  size: number;
  mime_type: string;
  thumb_url: string | null;
  /** A picture the app sends as a photo (drawn again, smaller) unless the person asks for the file. */
  photo: boolean;
  /** A video the app makes smaller before sending, unless the person asks for the file. */
  video?: boolean;
}

/** A prepared video to send (src-tauri/src/video.rs). */
export interface VideoSend {
  job: string;
  rootHex: string;
  fileName: string;
  caption: string | null;
  replyTo: number | null;
  width: number;
  height: number;
  durationMs: number;
  /** Its first frame, small, JPEG, base64. */
  frameB64: string | null;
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
  /** From the app it said it runs; empty if not known yet. */
  kind: "android" | "ios" | "computer" | "";
  /** When this computer last heard from it; 0 if never. */
  seen_ms: number;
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
    | "removed"
    | "group"
    | "group_invite"
    | "paired"
    | "pair_failed";
  contact_hex: string;
  id: number;
}

/** A relay this computer manages (PROTOCOL §9.7). */
export interface LinkedRelay {
  relay_url: string;
  relay_id_hex: string;
  label: string;
  added_ms: number;
  version: string;
}

export interface RelayStats {
  version: string;
  started_ms: number;
  uptime_secs: number;
  features: string[];
  tls: boolean;
  quic: boolean;
  cert_expires_ms: number | null;
  access: { mode: string; list_size: number; connections: number; endpoints: number; allowed_total: number; denied_total: number; over_capacity_total: number };
  sessions: number;
  max_sessions: number;
  peak_connections: number;
  traffic: { bytes_in: number; bytes_out: number; packets_in: number; packets_out: number; packets_dropped: number; bytes_rate_limited: number; conns_rate_limited: number };
  mailbox: {
    mailboxes: number;
    max_mailboxes: number;
    mail: number;
    bytes: number;
    max_bytes: number;
    visitors: number;
    badged: number;
    blocked_roots: number;
    online: number;
    /** Devices online now and the most at once in the last day / month (0 from older relays). */
    online_devices?: number;
    peak_online_devices_day?: number;
    peak_online_devices_month?: number;
    put: number;
    fetched: number;
    refused: Record<string, number>;
    lookups_rate_limited: number;
  } | null;
  admin_requests: number;
}

/** One history point; counters are per minute (day) or per hour (month). */
export interface RelaySample {
  at_ms: number;
  connections: number;
  endpoints: number;
  sessions: number;
  mailboxes: number;
  mail: number;
  mail_bytes: number;
  bytes_in: number;
  bytes_out: number;
  denied: number;
  over_capacity: number;
  put: number;
  refused: number;
  /** 0 from older relays. */
  online_devices?: number;
}

/** What a pasted or scanned link is (the Add box). */
export interface LinkInfo {
  kind: "contact" | "relay_admin" | "device_link" | "invalid" | "unknown";
  name: string;
  fingerprint: string;
  /** The relay URL, for a relay admin invite. */
  target: string;
  known: boolean;
  is_self: boolean;
  error: string;
}

/** One account's mail on a relay. */
export interface MailUsage {
  mailbox: string;
  root: string;
  me: boolean;
  contact_name: string;
  at_name: string;
  mail: number;
  bytes: number;
  oldest_ms: number | null;
  newest_ms: number | null;
  registered_ms: number;
  last_seen_ms: number;
  expires_ms: number;
  max_mail: number;
  max_bytes: number;
  secured: boolean;
  passes: number;
  visitor: boolean;
  pq_pinned: boolean;
  badge: boolean;
  level: number | null;
}

export interface RelayAudit {
  at_ms: number;
  admin: string;
  action: string;
  target: string;
  detail: string;
}

export interface RelayAdmins {
  admins: { id: string; label: string; added_ms: number; last_used_ms: number | null; you: boolean }[];
  blocks: { endpoints: { id: string; at_ms: number; by: string }[]; roots: { id: string; at_ms: number; by: string }[] };
}

export type RelayAction =
  | "clear_mailbox"
  | "drop_mailbox"
  | "block_endpoint"
  | "unblock_endpoint"
  | "block_root"
  | "unblock_root"
  | "reload"
  | "prune"
  | "invite"
  | "revoke";

/** Errors come back as plain sentences. */
export function errorText(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : "Something went wrong.";
}

export const api = {
  status: () => invoke<Status>("status"),
  openAccount: () => invoke<void>("open_account"),
  listProfiles: () => invoke<ProfileView[]>("list_profiles"),
  switchProfile: (id: string) => invoke<void>("switch_profile", { id }),
  beginAddProfile: () => invoke<void>("begin_add_profile"),
  cancelAddProfile: () => invoke<void>("cancel_add_profile"),
  signOut: () => invoke<void>("sign_out"),
  createAccount: (name: string) => invoke<string[]>("create_account", { name }),
  restoreAccount: (name: string, phrase: string) => invoke<void>("restore_account", { name, phrase }),
  accountWords: () => invoke<string[]>("account_words"),
  saveAccountWords: (path: string) => invoke<void>("save_account_words", { path }),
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
  /** Removes another device; returns the groups where only an admin can change the key. */
  removeDevice: (id: string) => invoke<string[]>("remove_device", { id }),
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
  sendFile: (rootHex: string, path: string, caption?: string | null, replyTo?: number | null) =>
    invoke<Message>("send_file", { rootHex, path, caption: caption ?? null, replyTo: replyTo ?? null }),
  /** `asFile[i]` true sends that file as it is; a picture otherwise goes as a photo (drawn again, smaller). */
  sendFiles: (rootHex: string, paths: string[], asFile: boolean[], caption?: string | null, replyTo?: number | null) =>
    invoke<Message[]>("send_files", {
      rootHex,
      paths,
      asFile,
      caption: caption ?? null,
      replyTo: replyTo ?? null,
    }),
  sendFileBytes: (
    rootHex: string,
    dataB64: string,
    fileName: string,
    mimeType: string,
    caption?: string | null,
    replyTo?: number | null,
    /** True sends the file as it is; a picture otherwise goes as a photo. */
    asFile?: boolean,
  ) =>
    invoke<Message>("send_file_bytes", {
      rootHex,
      dataB64,
      fileName,
      mimeType,
      caption: caption ?? null,
      replyTo: replyTo ?? null,
      asFile: asFile ?? null,
    }),
  fileInfoPreview: (path: string) => invoke<StagedFileInfo>("file_info_preview", { path }),
  videoOpen: (path: string) => invoke<{ job: string; size: number }>("video_open", { path }),
  videoRead: async (job: string, start: number, end: number) =>
    new Uint8Array(await invoke<ArrayBuffer>("video_read", { job, start, end })),
  videoWrite: (job: string, position: number, data: Uint8Array) =>
    invoke<void>("video_write", data, { headers: { "x-job": job, "x-pos": String(position) } }),
  videoClose: (job: string) => invoke<void>("video_close", { job }),
  videoSend: (video: VideoSend) => invoke<Message>("video_send", { video }),
  wallpaper: (rootHex: string, value?: string) => invoke<string>("wallpaper", { rootHex, value }),
  /** Mutes a chat (contact root or group id) until `untilMs`, or unmutes it (null). Your other devices follow. */
  setMute: (rootHex: string, untilMs: number | null) => invoke<void>("set_mute", { rootHex, untilMs }),
  pinMessage: (rootHex: string, messageId: number) => invoke<void>("pin_message", { rootHex, messageId }),
  unpinMessage: (rootHex: string, messageId: number) => invoke<void>("unpin_message", { rootHex, messageId }),
  pinnedMessages: (rootHex: string) => invoke<Message[]>("pinned_messages", { rootHex }),
  cancelTransfer: (sha256Hex: string) => invoke<void>("cancel_transfer", { sha256Hex }),
  resumeTransfer: (sha256Hex: string) => invoke<void>("resume_transfer", { sha256Hex }),
  appVersion: () => invoke<string>("app_version"),
  openUrl: (url: string) => invoke<void>("open_url", { url }),
  /** With `automatic`, only a site on the app's built-in list is asked, and every other link gets
   *  `null` back without anything being sent (veasna-desktop#42). */
  fetchLinkPreview: (url: string, automatic: boolean) =>
    invoke<LinkPreview | null>("fetch_link_preview", { url, automatic }),
  onTransfer: (f: (e: TransferEvent) => void): Promise<UnlistenFn> => listen<TransferEvent>("transfer", (e) => f(e.payload)),
  saveFile: (messageId: number, path: string) => invoke<void>("save_file", { messageId, path }),
  /** Opens a file that was saved, with the system's default app for it. */
  openPath: (path: string) => invoke<void>("open_path", { path }),
  /** Opens a received file with the system's own app. */
  openFile: (messageId: number) => invoke<void>("open_file", { messageId }),
  /** A picture file as a data URL; with `side`, scaled so its longer side is about that many pixels. */
  picture: (messageId: number, side?: number) => invoke<string | null>("picture", { messageId, side: side ?? null }),
  /** `levels`: loudness measured while recording; the engine makes the waveform. */
  sendVoice: (rootHex: string, audioB64: string, mimeType: string, durationMs: number, levels: number[]) =>
    invoke<Message>("send_voice", { rootHex, audioB64, mimeType, durationMs, levels }),
  sendSticker: (rootHex: string, sticker: Sticker, replyTo: number | null) =>
    invoke<Message>("send_sticker", { rootHex, sticker: { ...sticker, kind: "webp", relays: sticker.relays ?? [] }, replyTo }),
  /** A server pack's sticker as a checked data URL, or null (show its emoji). */
  stickerFile: (sticker: Sticker) =>
    invoke<string | null>("sticker_file", { sticker: { ...sticker, kind: "webp", relays: sticker.relays ?? [] } }),
  /** A pack on a Main Server (`src` = `server:<host>`), as its public JSON text. */
  stickerPack: (src: string, pack: string, relays: string[] = []) =>
    invoke<string>("sticker_pack", { src, pack, relays }),
  /** Makes picked pictures into sticker files (512 px WebP, base64) for the pack maker. */
  makeStickers: (paths: string[], cutout = false) =>
    invoke<{ webp: string; w: number; h: number; name: string; error: string | null }[]>("make_stickers", { paths, cutout }),
  /** Whether this computer can cut the subject out of a picture (macOS 14 and later). */
  stickerCutoutAvailable: () => invoke<boolean>("sticker_cutout_available"),
  /** Publishes one of your own packs to your relays (PROTOCOL §5.6.3); returns its JSON. */
  publishStickerPack: (
    pack: string,
    title: string,
    icon: string,
    stickers: { id: string; webp: string; emoji: string; keywords: string[] }[],
  ) => invoke<string>("publish_sticker_pack", { pack, title, icon, stickers }),
  /** Your own packs, as JSON each. */
  myStickerPacks: () => invoke<string[]>("my_sticker_packs"),
  removeStickerPack: (pack: string) => invoke<void>("remove_sticker_pack", { pack }),
  /** A voice message or audio file as a data URL, once it is here. */
  audio: (messageId: number) => invoke<string | null>("audio", { messageId }),
  /** Call when a contact's voice message starts playing. */
  markPlayed: (rootHex: string, messageId: number) => invoke<void>("mark_played", { rootHex, messageId }),
  /** Call while the chat is on screen and the window visible. */
  markRead: (rootHex: string) => invoke<void>("mark_read", { rootHex }),
  groups: () => invoke<Group[]>("groups"),
  createGroup: (title: string, members: string[]) => invoke<Group>("create_group", { title, members }),
  /** Renames a group and/or sets who is in it (null leaves that part as it is). */
  updateGroup: (uidHex: string, title: string | null, members: string[] | null) =>
    invoke<Group>("update_group", { uidHex, title, members }),
  leaveGroup: (uidHex: string) => invoke<void>("leave_group", { uidHex }),
  /** Becomes the admin of a group that has none. */
  claimGroupAdmin: (uidHex: string) => invoke<Group>("claim_group_admin", { uidHex }),
  /** Makes members admins too; admins are never taken away. */
  makeGroupAdmins: (uidHex: string, members: string[]) => invoke<Group>("make_group_admins", { uidHex, members }),
  /** The owner takes the admin right from an admin, or an admin steps down when it is you. */
  removeGroupAdmin: (uidHex: string, rootHex: string) => invoke<Group>("remove_group_admin", { uidHex, rootHex }),
  /** The owner hands the group to a member, who becomes an admin too. */
  makeGroupOwner: (uidHex: string, rootHex: string) => invoke<Group>("make_group_owner", { uidHex, rootHex }),
  /** Claims a group back after the members replaced you while you were away. */
  claimGroupBack: (uidHex: string) => invoke<Group>("claim_group_back", { uidHex }),
  /** Invites a contact; they join when they accept. */
  inviteToGroup: (uidHex: string, rootHex: string) => invoke<void>("invite_to_group", { uidHex, rootHex }),
  groupInvites: () => invoke<GroupInvite[]>("group_invites"),
  answerGroupInvite: (groupHex: string, accept: boolean) => invoke<void>("answer_group_invite", { groupHex, accept }),
  /** Sends a message (its text or file) on to these contacts. Returns how many got it. */
  forward: (messageId: number, to: string[]) => invoke<number>("forward", { messageId, to }),
  /** How these contacts are (PROTOCOL §9.8); their relays are asked at most once a minute each. */
  contactStatuses: (rootsHex: string[]) => invoke<ContactStatus[]>("contact_statuses", { rootsHex }),
  /** Who may see your online status: "everybody", "contacts" or "nobody". */
  statusVisibility: () => invoke<string>("status_visibility"),
  setStatusVisibility: (who: string) => invoke<void>("set_status_visibility", { who }),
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
  /** A @@name certificate held here; an empty root means yours. */
  nameCert: (rootHex: string) => invoke<NameCert | null>("name_cert", { rootHex }),
  /** Saves a @@name certificate and its witnesses as a .veasna-cert file. */
  saveNameCert: (rootHex: string, path: string) => invoke<void>("save_name_cert", { rootHex, path }),
  /** Searches the member directory. */
  dirSearch: (q: string) => invoke<DirEntry[]>("dir_search", { q }),
  /** A directory picture as a data URL. */
  dirThumb: (sha: string) => invoke<string | null>("dir_thumb", { sha }),
  dirSettings: () => invoke<DirSettings>("dir_settings"),
  /** How you appear in the member directory. */
  setDirProfile: (byDisplay: boolean, photo: boolean) =>
    invoke<DirSettings>("set_dir_profile", { byDisplay, photo }),
  /** A picture as a data URL, if it is on this computer; an empty root means yours. */
  avatar: (rootHex: string) => invoke<string | null>("avatar", { rootHex }),
  /** `picture`: a file path to use, or "" to keep the current one. */
  setProfile: (name: string, picture: string, remove: boolean) =>
    invoke<Person>("set_profile", { name, picture, remove }),
  getSettings: () => invoke<Settings>("get_settings"),
  setSettings: (settings: Settings) => invoke<void>("set_settings", { settings }),
  setNotify: (notify: boolean, notifyText: boolean) => invoke<void>("set_notify", { notify, notifyText }),
  /** Quick Drop: your other devices nearby, sending to them, the list of drops. */
  dropNearby: () => invoke<NearbyDevice[]>("drop_nearby"),
  dropSend: (deviceHex: string, paths: string[]) => invoke<string>("drop_send", { deviceHex, paths }),
  drops: () => invoke<Drop[]>("drops"),
  dropFolder: () => invoke<string>("drop_folder"),
  /** "" puts it back in Downloads. Returns the folder in use. */
  setDropFolder: (path: string) => invoke<string>("set_drop_folder", { path }),
  /** Nearby: chat with people on this network (PROTOCOL §6.6). */
  nearbyState: () => invoke<NearbyState>("nearby_state"),
  nearbyOpen: (name: string, emoji: string) => invoke<NearbyState>("nearby_open", { name, emoji }),
  nearbyClose: () => invoke<void>("nearby_close"),
  nearbyStop: () => invoke<void>("nearby_stop"),
  nearbyStay: (minutes: number) => invoke<void>("nearby_stay", { minutes }),
  nearbyScan: () => invoke<void>("nearby_scan"),
  nearbyShake: () => invoke<number>("nearby_shake"),
  nearbySend: (keyHex: string, text: string) => invoke<void>("nearby_send", { keyHex, text }),
  nearbyAnswer: (keyHex: string, answer: "accept" | "ignore" | "block") => invoke<void>("nearby_answer", { keyHex, answer }),
  nearbyAddContact: (keyHex: string) => invoke<boolean>("nearby_add_contact", { keyHex }),
  nearbyMessages: (keyHex: string) => invoke<NearbyMessage[]>("nearby_messages", { keyHex }),
  onNearby: (f: () => void): Promise<UnlistenFn> => listen<null>("nearby", () => f()),
  /** Relays you run (PROTOCOL §9.7). */
  describeLink: (text: string) => invoke<LinkInfo>("describe_link", { text }),
  relayAdminLink: (link: string) => invoke<LinkedRelay>("relay_admin_link", { link }),
  relayAdminRelays: () => invoke<LinkedRelay[]>("relay_admin_relays"),
  relayAdminStats: (relay: string, history: "none" | "day" | "month") =>
    invoke<{ stats: RelayStats; history: RelaySample[] }>("relay_admin_stats", { relay, history }),
  relayAdminUsage: (relay: string, sort: string, offset: number, limit: number) =>
    invoke<{ total: number; rows: MailUsage[] }>("relay_admin_usage", { relay, sort, offset, limit }),
  relayAdminName: (root: string) => invoke<string>("relay_admin_name", { root }),
  relayAdminAudit: (relay: string, limit: number) => invoke<RelayAudit[]>("relay_admin_audit", { relay, limit }),
  relayAdminAdmins: (relay: string) => invoke<RelayAdmins>("relay_admin_admins", { relay }),
  relayAdminAction: (relay: string, action: RelayAction, target = "", label = "") =>
    invoke<{ changed: number; bytes: number; invite: string }>("relay_admin_action", { relay, action, target, label }),
  relayAdminUnlink: (relay: string) => invoke<void>("relay_admin_unlink", { relay }),
  onDrop: (f: (e: DropEvent) => void): Promise<UnlistenFn> => listen<DropEvent>("drop", (e) => f(e.payload)),
  onEvent: (f: (e: CoreEvent) => void): Promise<UnlistenFn> => listen<CoreEvent>("core", (e) => f(e.payload)),
  /** Why the code this device showed didn't work, in plain words. */
  onPairError: (f: (why: string) => void): Promise<UnlistenFn> => listen<string>("pair_error", (e) => f(e.payload)),
};

// Groups shown in the chat list next to contacts, and the words used for them.
import type { Contact, Group, GroupMember, Message } from "../api";

/** A group as a chat-list entry. Left groups stay, so their history can be read. */
export function groupChat(g: Group): Contact {
  return {
    root_hex: g.uid_hex,
    name: g.title,
    state: "approved",
    note: "",
    fingerprint: "",
    safety_number: "",
    unread: g.left ? 0 : g.unread,
    avatar: null,
    badges: 0,
    last: g.last,
    muted_until_ms: g.muted_until_ms,
    group: g,
  };
}

/** "You, Ana and 3 others" style line under a group's name. */
export function memberLine(g: Group): string {
  const n = g.members.length;
  if (g.removed) return "You were removed from this group";
  if (g.left) return "You left this group";
  return n === 1 ? "Only you" : `${n} people`;
}

/** Who wrote a group message, as shown above its bubble. */
export function senderName(g: Group, m: Message): string {
  if (m.outgoing) return "You";
  const member = g.members.find((p) => p.root_hex === m.sender_hex);
  return member?.name || m.sender_name || "Someone";
}

/** Structured preview of a group's last message so the UI can emphasize the sender name. */
export function groupPreviewParts(g: Group, text: string): { sender?: string; text: string } {
  if (!g.last) return { text: memberLine(g) };
  return { sender: senderName(g, g.last), text };
}

/** Preview of a group's last message, with who wrote it. */
export function groupPreview(g: Group, text: string): string {
  const p = groupPreviewParts(g, text);
  return p.sender ? `${p.sender}: ${p.text}` : p.text;
}

/** What a member's row in a group's Admins list offers this account (PROTOCOL §4.8.7). */
export type MemberAdminAction = "make" | "remove" | null;

/**
 * The admin tools a group shows this account. Only the owner removes admins and hands the group on;
 * admins change the name and people, make admins and step down. Older apps can't follow the owner
 * rules, so those wait until every member's app supports them (`all_support_admin_v2`).
 */
export function adminTools(g: Group) {
  const live = !g.left;
  const inCharge = live && g.i_admin;
  const v2 = g.all_support_admin_v2;
  const owner = live && g.i_owner;
  const handOnLocked = g.succession_until_ms > 0;
  return {
    /** An admin: may change the group. */
    inCharge,
    /** The Admins list is shown (with Make admin and, for the owner with v2, Remove admin and Make owner). */
    showAdmins: inCharge && (g.all_support_admin || (g.i_admin && g.admins.length === 1)),
    member(m: GroupMember): MemberAdminAction {
      if (!inCharge || m.me) return null;
      if (!m.admin) return g.all_support_admin || g.admins.length === 1 ? "make" : null;
      return owner && v2 && !m.owner && m.root_hex !== g.prev_owner_hex ? "remove" : null;
    },
    /** The owner may hand the group to this member (not for 6 months after the members made them owner). */
    makeOwner(m: GroupMember): boolean {
      return owner && v2 && !m.me && !handOnLocked;
    },
    /** You are an admin but not the owner, and may give it up. */
    stepDown: inCharge && !g.i_owner && v2,
    /** The members replaced you while you were away, and you may claim the group back. */
    claimBack: live && g.can_claim_back && v2,
    /** The owner can't be taken out; admins only by the owner; the replaced owner not at all. */
    canTakeOut(m: GroupMember): boolean {
      if (m.owner || m.root_hex === g.prev_owner_hex) return false;
      return !m.admin || (owner && v2);
    },
  };
}

/** A member's name by root, for the owner lines. */
export function nameOf(g: Group, root: string): string {
  const m = g.members.find((x) => x.root_hex === root);
  if (m?.me) return "You";
  return m?.name || "Someone";
}

/** Who comes after the owner: the earliest other admin, else the earliest other member (§4.8.7). */
export function successorOf(g: Group): GroupMember | undefined {
  const others = g.members.filter((m) => m.root_hex !== g.owner_hex).sort((a, b) => a.joined - b.joined);
  return others.find((m) => m.admin) ?? others[0];
}

/** Where a message sits in a run of messages from one person on one day. */
export interface RunPlace {
  /** The first of the run: their name goes above it. */
  first: boolean;
  /** The last of the run: their picture goes beside it. */
  last: boolean;
}

const sameRun = (a: Message | undefined, b: Message | undefined): boolean =>
  !!a && !!b && !a.outgoing && !b.outgoing && a.sender_hex === b.sender_hex &&
  new Date(a.hlc_ms).toDateString() === new Date(b.hlc_ms).toDateString();

/** For each message of a group, whether it starts or ends a run of one person's messages. */
export function runPlaces(list: Message[]): RunPlace[] {
  return list.map((m, i) => ({ first: !sameRun(list[i - 1], m), last: !sameRun(m, list[i + 1]) }));
}

/** The label next to a member's name: "owner", "admin", or nothing. */
export function roleOf(g: Group, rootHex: string): "owner" | "admin" | null {
  if (g.owner_hex && g.owner_hex === rootHex) return "owner";
  return g.admins.includes(rootHex) ? "admin" : null;
}

/** A hue (0–359) for a person's name and initials, the same on every device. */
export function nameHue(rootHex: string): number {
  let h = 0;
  for (const ch of rootHex.slice(0, 16)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

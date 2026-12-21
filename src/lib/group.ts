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
 * The admin tools a group shows this account. Older apps can't follow a demote or a takeover, so
 * those wait until every member's app supports them (`all_support_admin_v2`).
 */
export function adminTools(g: Group) {
  const live = !g.left;
  const inCharge = live && (g.i_admin || g.i_displaced);
  const v2 = g.all_support_admin_v2;
  const adminCount = g.admins.length;
  return {
    /** An admin, or an admin someone took over from: may change the group. */
    inCharge,
    /** The Admins list is shown (with Make admin and, with v2, Remove admin and Step down). */
    showAdmins: inCharge && (g.all_support_admin || (g.i_admin && adminCount === 1)),
    member(m: GroupMember): MemberAdminAction {
      if (!inCharge || m.me) return null;
      if (!m.admin) return g.all_support_admin || adminCount === 1 ? "make" : null;
      return v2 ? "remove" : null;
    },
    /** You are one of several admins, and may give it up. */
    stepDown: live && g.i_admin && adminCount > 1 && v2,
    /** Every admin has been silent for 30 days, and you may take over. */
    takeOver: live && g.can_take_over && v2,
    /** Someone took over while you were away, and you may take it back. */
    takeBack: live && g.i_displaced && v2,
    /** An admin can't be taken out of the group while a takeover put them aside. */
    canTakeOut(m: GroupMember): boolean {
      if (m.displaced) return false;
      return !m.admin || (v2 && adminCount > 1);
    },
  };
}

/** Who took the group over, for "… took over this group while you were away". */
export function takenOverBy(g: Group): string {
  const names = g.members.filter((m) => m.admin && !m.me).map((m) => m.name || "Someone");
  return names.length ? names.join(", ") : "Someone";
}

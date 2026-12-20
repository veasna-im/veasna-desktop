// Groups shown in the chat list next to contacts, and the words used for them.
import type { Contact, Group, Message } from "../api";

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

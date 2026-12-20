import { describe, expect, it } from "vitest";
import type { Group, Message } from "../api";
import { groupChat, groupPreview, groupPreviewParts, memberLine, senderName } from "./group";

const msg = (o: Partial<Message>): Message => ({
  id: 1, env_id: "e", random_id: 0, outgoing: false, hlc_ms: 0, text: "hi", reply_to_id: null, edited: false,
  deleted: false, delivered: false, read: false, reactions: [], file: null, voice: null, listened: false,
  sender_hex: "bb", sender_name: "Bobby", ...o,
});
const group = (o: Partial<Group> = {}): Group => ({
  uid_hex: "ff", title: "Trip", epoch: 1, left: false, removed: false, last: null, unread: 2, updated_ms: 0,
  admins: ["aa"], i_admin: true, all_support_admin: true, notice: "",
  members: [
    { root_hex: "aa", name: "Me", me: true, contact: false, admin: true, supports_admin: true },
    { root_hex: "bb", name: "Bob", me: false, contact: true, admin: false, supports_admin: true },
    { root_hex: "cc", name: "", me: false, contact: false, admin: false, supports_admin: true },
  ],
  ...o,
});

describe("groups", () => {
  it("names senders by contact name, then the name they sent", () => {
    expect(senderName(group(), msg({}))).toBe("Bob");
    expect(senderName(group(), msg({ sender_hex: "cc", sender_name: "Chan" }))).toBe("Chan");
    expect(senderName(group(), msg({ sender_hex: "dd", sender_name: "" }))).toBe("Someone");
    expect(senderName(group(), msg({ outgoing: true }))).toBe("You");
  });
  it("counts people and says when you left", () => {
    expect(memberLine(group())).toBe("3 people");
    expect(memberLine(group({ left: true }))).toBe("You left this group");
    expect(memberLine(group({ left: true, removed: true }))).toBe("You were removed from this group");
  });
  it("shows a group as an approved chat without unread once left", () => {
    expect(groupChat(group()).state).toBe("approved");
    expect(groupChat(group({ left: true })).unread).toBe(0);
    expect(groupPreview(group({ last: msg({}) }), "hi")).toBe("Bob: hi");
    expect(groupPreviewParts(group({ last: msg({}) }), "hi")).toEqual({ sender: "Bob", text: "hi" });
    expect(groupPreviewParts(group(), "hi")).toEqual({ text: "3 people" });
  });
});

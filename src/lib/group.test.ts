import { describe, expect, it } from "vitest";
import type { Group, Message } from "../api";
import { adminTools, groupChat, groupPreview, groupPreviewParts, memberLine, senderName, takenOverBy } from "./group";

const msg = (o: Partial<Message>): Message => ({
  id: 1, env_id: "e", random_id: 0, outgoing: false, hlc_ms: 0, text: "hi", reply_to_id: null, edited: false,
  deleted: false, delivered: false, read: false, reactions: [], file: null, voice: null, listened: false,
  sender_hex: "bb", sender_name: "Bobby", ...o,
});
const group = (o: Partial<Group> = {}): Group => ({
  uid_hex: "ff", title: "Trip", epoch: 1, left: false, removed: false, last: null, unread: 2, updated_ms: 0,
  admins: ["aa"], i_admin: true, all_support_admin: true, notice: "",
  all_support_admin_v2: false, displaced: [], i_displaced: false, can_take_over: false,
  members: [
    { root_hex: "aa", name: "Me", me: true, contact: false, admin: true, supports_admin: true, supports_admin_v2: false, displaced: false, heard_ms: 0 },
    { root_hex: "bb", name: "Bob", me: false, contact: true, admin: false, supports_admin: true, supports_admin_v2: false, displaced: false, heard_ms: 0 },
    { root_hex: "cc", name: "", me: false, contact: false, admin: false, supports_admin: true, supports_admin_v2: false, displaced: false, heard_ms: 0 },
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

describe("admin tools (PROTOCOL §4.8.7)", () => {
  const v2 = (o: Partial<Group> = {}) =>
    group({
      all_support_admin_v2: true,
      admins: ["aa", "bb"],
      members: [
        { root_hex: "aa", name: "Me", me: true, contact: false, admin: true, supports_admin: true, supports_admin_v2: true, displaced: false, heard_ms: 1 },
        { root_hex: "bb", name: "Bob", me: false, contact: true, admin: true, supports_admin: true, supports_admin_v2: true, displaced: false, heard_ms: 1 },
        { root_hex: "cc", name: "", me: false, contact: false, admin: false, supports_admin: true, supports_admin_v2: true, displaced: false, heard_ms: 1 },
      ],
      ...o,
    });
  it("offers Remove admin and Step down only when every app supports them", () => {
    const t = adminTools(v2());
    expect(t.member(v2().members[1])).toBe("remove");
    expect(t.member(v2().members[2])).toBe("make");
    expect(t.stepDown).toBe(true);
    const old = adminTools(v2({ all_support_admin_v2: false }));
    expect(old.member(v2().members[1])).toBe(null);
    expect(old.stepDown).toBe(false);
    expect(old.canTakeOut(v2().members[1])).toBe(false);
  });
  it("the last admin can't step down", () => {
    expect(adminTools(v2({ admins: ["aa"] })).stepDown).toBe(false);
  });
  it("a member takes over only when allowed, and a displaced admin takes back", () => {
    const member = v2({ i_admin: false, admins: ["bb"], can_take_over: true });
    expect(adminTools(member).takeOver).toBe(true);
    expect(adminTools(member).inCharge).toBe(false);
    expect(adminTools({ ...member, all_support_admin_v2: false }).takeOver).toBe(false);
    const away = v2({ i_admin: false, admins: ["cc"], i_displaced: true, displaced: ["aa"] });
    expect(adminTools(away).takeBack).toBe(true);
    expect(adminTools(away).inCharge).toBe(true);
    expect(takenOverBy({ ...away, members: away.members.map((m) => ({ ...m, admin: m.root_hex === "cc", name: m.root_hex === "cc" ? "Chan" : m.name })) })).toBe("Chan");
  });
  it("someone taken over from can't be taken out", () => {
    const g = v2({ displaced: ["bb"] });
    expect(adminTools(g).canTakeOut({ ...g.members[1], admin: false, displaced: true })).toBe(false);
  });
});

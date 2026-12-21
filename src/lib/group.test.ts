import { describe, expect, it } from "vitest";
import type { Group, Message } from "../api";
import { adminTools, groupChat, groupPreview, groupPreviewParts, memberLine, nameOf, senderName, successorOf } from "./group";

const msg = (o: Partial<Message>): Message => ({
  id: 1, env_id: "e", random_id: 0, outgoing: false, hlc_ms: 0, text: "hi", reply_to_id: null, edited: false,
  deleted: false, delivered: false, read: false, reactions: [], file: null, voice: null, listened: false,
  sender_hex: "bb", sender_name: "Bobby", ...o,
});
const group = (o: Partial<Group> = {}): Group => ({
  uid_hex: "ff", title: "Trip", epoch: 1, left: false, removed: false, last: null, unread: 2, updated_ms: 0,
  admins: ["aa"], i_admin: true, all_support_admin: true, notice: "",
  all_support_admin_v2: false, owner_hex: "aa", i_owner: true, prev_owner_hex: "", succession_until_ms: 0,
  can_claim_back: false, owner_away: false, muted_until_ms: 0,
  members: [
    { root_hex: "aa", name: "Me", me: true, contact: false, admin: true, supports_admin: true, supports_admin_v2: false, owner: true, joined: 0, heard_ms: 0 },
    { root_hex: "bb", name: "Bob", me: false, contact: true, admin: false, supports_admin: true, supports_admin_v2: false, owner: false, joined: 1, heard_ms: 0 },
    { root_hex: "cc", name: "", me: false, contact: false, admin: false, supports_admin: true, supports_admin_v2: false, owner: false, joined: 2, heard_ms: 0 },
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
        { root_hex: "aa", name: "Me", me: true, contact: false, admin: true, supports_admin: true, supports_admin_v2: true, owner: true, joined: 0, heard_ms: 1 },
        { root_hex: "bb", name: "Bob", me: false, contact: true, admin: true, supports_admin: true, supports_admin_v2: true, owner: false, joined: 1, heard_ms: 1 },
        { root_hex: "cc", name: "", me: false, contact: false, admin: false, supports_admin: true, supports_admin_v2: true, owner: false, joined: 2, heard_ms: 1 },
      ],
      ...o,
    });
  it("only the owner removes admins and hands the group on, when every app supports it", () => {
    const t = adminTools(v2());
    expect(t.member(v2().members[1])).toBe("remove");
    expect(t.member(v2().members[2])).toBe("make");
    expect(t.makeOwner(v2().members[2])).toBe(true);
    expect(t.stepDown).toBe(false);
    expect(t.canTakeOut(v2().members[1])).toBe(true);
    const old = adminTools(v2({ all_support_admin_v2: false }));
    expect(old.member(v2().members[1])).toBe(null);
    expect(old.makeOwner(v2().members[2])).toBe(false);
    expect(old.canTakeOut(v2().members[1])).toBe(false);
  });
  it("an admin who isn't the owner removes no admin, and may step down", () => {
    const bob = v2({ owner_hex: "bb", i_owner: false });
    const t = adminTools({ ...bob, members: bob.members.map((m) => ({ ...m, owner: m.root_hex === "bb" })) });
    expect(t.member(bob.members[1])).toBe(null);
    expect(t.canTakeOut({ ...bob.members[1], owner: true })).toBe(false);
    expect(t.canTakeOut(bob.members[2])).toBe(true);
    expect(t.makeOwner(bob.members[2])).toBe(false);
    expect(t.stepDown).toBe(true);
  });
  it("after the members replaced the owner: no hand-on, the old owner stays, and may claim back", () => {
    const made = v2({ succession_until_ms: 99, prev_owner_hex: "bb" });
    expect(adminTools(made).makeOwner(made.members[2])).toBe(false);
    expect(adminTools(made).member(made.members[1])).toBe(null);
    expect(adminTools(made).canTakeOut(made.members[1])).toBe(false);
    const back = v2({ i_owner: false, owner_hex: "bb", can_claim_back: true });
    expect(adminTools(back).claimBack).toBe(true);
    expect(adminTools({ ...back, all_support_admin_v2: false }).claimBack).toBe(false);
  });
  it("names the successor: the earliest other admin, else the earliest member", () => {
    expect(successorOf(v2())?.root_hex).toBe("bb");
    expect(successorOf(v2({ admins: ["aa"], members: v2().members.map((m) => ({ ...m, admin: m.me })) }))?.root_hex).toBe("bb");
    expect(nameOf(v2(), "aa")).toBe("You");
    expect(nameOf(v2(), "bb")).toBe("Bob");
  });
});

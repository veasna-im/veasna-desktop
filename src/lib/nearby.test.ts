import { describe, expect, it } from "vitest";
import { composerNote, personLine, sortPeople, stayLeft } from "./nearby";
import type { NearbyPerson } from "../api";

const p = (over: Partial<NearbyPerson>): NearbyPerson => ({
  key_hex: "k",
  name: "Dara",
  emoji: "🌴",
  status: "new",
  here: true,
  wave_text: "",
  last_text: "",
  last_ms: 0,
  unread: 0,
  they_offer_contact: false,
  i_offered_contact: false,
  shake_at_ms: null,
  shake_match: false,
  ...over,
});

describe("Nearby words", () => {
  it("says where a chat stands", () => {
    expect(personLine(p({ status: "asked", wave_text: "Hi!" }))).toBe("Waved: “Hi!”");
    expect(personLine(p({ status: "waiting" }))).toContain("Waiting");
    expect(personLine(p({ status: "open", last_text: "See you" }))).toBe("See you");
    expect(personLine(p({ here: false }))).toBe("Left");
    expect(personLine(p({ shake_match: true }))).toBe("Shook at the same time");
  });
  it("says when you can't write", () => {
    expect(composerNote(p({ status: "open" }))).toBe("");
    expect(composerNote(p({ status: "new" }))).toBe("");
    expect(composerNote(p({ status: "waiting" }))).toContain("accept");
    expect(composerNote(undefined)).toBe("They left Nearby.");
  });
  it("counts down a stay", () => {
    expect(stayLeft(0, 1000)).toBe("");
    expect(stayLeft(61_000, 1000)).toBe("1 min");
    expect(stayLeft(30 * 60_000, 0)).toBe("30 min");
  });
  it("puts waves first", () => {
    const s = sortPeople([
      p({ key_hex: "a" }),
      p({ key_hex: "s", shake_match: true }),
      p({ key_hex: "b", status: "open", last_ms: 5 }),
      p({ key_hex: "c", status: "asked" }),
    ]);
    expect(s.map((x) => x.key_hex)).toEqual(["c", "b", "s", "a"]);
  });
});

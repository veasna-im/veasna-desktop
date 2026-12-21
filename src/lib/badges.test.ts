import { describe, expect, it } from "vitest";
import { badgesOf, BIT, levelHint } from "./badges";

describe("badgesOf", () => {
  it("shows one check, Official first, then the other badges in order", () => {
    const all = badgesOf(BIT.tester | BIT.supporter | BIT.contributor | BIT.verified | BIT.official);
    expect(all.map((b) => b.kind)).toEqual(["official", "tester", "supporter", "contributor"]);
    expect(badgesOf(BIT.verified | BIT.contributor).map((b) => b.kind)).toEqual(["verified", "contributor"]);
    expect(badgesOf(BIT.tester | BIT.earlyBird).map((b) => b.kind)).toEqual(["tester", "earlyBird"]);
  });
  it("shows nothing for no bits and ignores reserved ones", () => {
    expect(badgesOf(0)).toEqual([]);
    expect(badgesOf(1 << 9)).toEqual([]);
  });
  it("explains every badge in words", () => {
    for (const b of badgesOf(63)) expect(b.explain.length).toBeGreaterThan(10);
    expect(levelHint(0)).toMatch(/New/);
  });
});

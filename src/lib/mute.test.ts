import { describe, expect, it } from "vitest";
import { MUTE_FOREVER, isMuted, muteUntil, mutedLabel } from "./mute";

describe("mute", () => {
  const now = new Date(2026, 11, 21, 10, 0).getTime();

  it("ends a choice from now, or never", () => {
    expect(muteUntil(3_600_000, now)).toBe(now + 3_600_000);
    expect(muteUntil(null, now)).toBe(MUTE_FOREVER);
  });

  it("is muted only before the time", () => {
    expect(isMuted(0, now)).toBe(false);
    expect(isMuted(undefined, now)).toBe(false);
    expect(isMuted(now - 1, now)).toBe(false);
    expect(isMuted(now + 1, now)).toBe(true);
  });

  it("says until when", () => {
    expect(mutedLabel(0, now)).toBe("");
    expect(mutedLabel(MUTE_FOREVER, now)).toBe("Muted");
    expect(mutedLabel(now + 3_600_000, now)).toMatch(/^Muted until \d/);
    expect(mutedLabel(now + 2 * 86_400_000, now)).toMatch(/^Muted until .+, /);
  });
});

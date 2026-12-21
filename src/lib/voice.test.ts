import { describe, expect, it } from "vitest";
import {
  barCount,
  bars,
  clock,
  LIVE_BARS,
  liveLevel,
  nextSpeed,
  pickType,
  pushLevel,
} from "./voice";

describe("voice helpers", () => {
  it("prefers AAC, then Opus", () => {
    expect(pickType(() => true)).toBe("audio/mp4;codecs=mp4a.40.2");
    expect(
      pickType((t) => t === "audio/mp4" || t.startsWith("audio/webm")),
    ).toBe("audio/webm;codecs=opus");
    expect(pickType((t) => t.startsWith("audio/webm"))).toBe(
      "audio/webm;codecs=opus",
    );
    expect(pickType(() => false)).toBe("");
  });
  it("formats times", () => {
    expect(clock(4_250)).toBe("0:04");
    expect(clock(65_000)).toBe("1:05");
    expect(clock(-5)).toBe("0:00");
  });
  it("draws more bars for longer notes, within 24..56", () => {
    expect(barCount(1_000)).toBe(24);
    expect(barCount(10_000)).toBe(36);
    expect(barCount(600_000)).toBe(56);
  });
  it("keeps the loudest sample of each bar", () => {
    const w = Array.from({ length: 100 }, (_, i) => (i === 50 ? 31 : 1));
    const b = bars(w, 25);
    expect(b.length).toBe(25);
    expect(Math.max(...b)).toBe(31);
    expect(bars([], 3)).toEqual([0, 0, 0]);
  });
  it("cycles speeds", () => {
    expect(nextSpeed(1)).toBe(1.5);
    expect(nextSpeed(2)).toBe(1);
  });

  it("lifts quiet speech in the live strip and keeps it within 0..1", () => {
    expect(liveLevel(0)).toBe(0);
    expect(liveLevel(Number.NaN)).toBe(0);
    expect(liveLevel(0.03)).toBeGreaterThan(0.25);
    expect(liveLevel(5)).toBe(1);
  });

  it("keeps only the newest live bars", () => {
    let s: number[] = [];
    for (let i = 0; i < LIVE_BARS + 5; i++) s = pushLevel(s, i);
    expect(s).toHaveLength(LIVE_BARS);
    expect(s[0]).toBe(5);
    expect(s[s.length - 1]).toBe(LIVE_BARS + 4);
  });
});

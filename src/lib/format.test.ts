import { describe, expect, it } from "vitest";
import { grouped, humanSize, initials, preview, sameWord, wordsToCheck } from "./format";

describe("format", () => {
  it("sizes read like people say them", () => {
    expect(humanSize(1)).toBe("1 byte");
    expect(humanSize(512)).toBe("512 bytes");
    expect(humanSize(3 * 1024 * 1024 + 200_000)).toBe("3.2 MB");
    expect(humanSize(64 * 1024 * 1024)).toBe("64 MB");
  });

  it("initials take the first and last name", () => {
    expect(initials("Sok Veasna")).toBe("SV");
    expect(initials("  alice ")).toBe("A");
    expect(initials("")).toBe("?");
  });

  it("previews say who wrote and what", () => {
    const m = { text: "hi\nthere", deleted: false, outgoing: true, file: null };
    expect(preview(m)).toBe("You: hi there");
    expect(preview({ ...m, outgoing: false, file: { file_name: "a.pdf" } })).toBe("📎 a.pdf");
    expect(preview({ ...m, deleted: true })).toBe("You: Message deleted");
    expect(preview({ ...m, file: { file_name: "Voice message.m4a" }, voice: { duration_ms: 3000 } })).toBe("You: 🎤 Voice message");
    expect(preview({ ...m, text: "🔥", sticker: { pack: "fluent3d" } })).toBe("You: 🔥 Sticker");
    expect(preview(null)).toBe("");
  });

  it("two different words are checked, in order", () => {
    for (const r of [0, 0.2, 0.5, 0.99]) {
      const [a, b] = wordsToCheck(24, () => r);
      expect(a).toBeLessThan(b);
      expect(b).toBeLessThan(24);
    }
    expect(sameWord(" Apple ", "apple")).toBe(true);
    expect(sameWord("appl", "apple")).toBe(false);
  });

  it("long numbers are grouped", () => {
    expect(grouped("1234567890")).toBe("12345 67890");
    expect(grouped("7012-595C")).toBe("7012-595C");
  });
});

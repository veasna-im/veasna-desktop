import { describe, expect, it } from "vitest";
import { codeComplete, contactLinkIn, countdown, formatCode } from "./code";

describe("pairing codes", () => {
  it("formats what people type", () => {
    expect(formatCode("48251973")).toBe("482 51973");
    expect(formatCode("482-519 73 9")).toBe("482 51973");
    expect(formatCode("48")).toBe("48");
    expect(codeComplete("482 51973")).toBe(true);
    expect(codeComplete("482 5197")).toBe(false);
  });

  it("counts down in minutes and seconds", () => {
    expect(countdown(180_000)).toBe("3:00");
    expect(countdown(64_200)).toBe("1:05");
    expect(countdown(-5)).toBe("0:00");
  });

  it("takes only a link from a scanned code", () => {
    expect(contactLinkIn("  imcloud://card/v2/abcdefghijklmnopqrstuvwxyz \n")).toBe("imcloud://card/v2/abcdefghijklmnopqrstuvwxyz");
    expect(contactLinkIn("hello there")).toBeNull();
  });
});

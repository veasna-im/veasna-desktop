import { describe, expect, it } from "vitest";
import { actionDone, ago, count, percentOf, refusalName, shortKey, sparkPoints, uptime, whoIs } from "./relayAdmin";

describe("relay admin", () => {
  it("uptime reads like people say it", () => {
    expect(uptime(45)).toBe("45 s");
    expect(uptime(300)).toBe("5 min");
    expect(uptime(7500)).toBe("2 h 5 min");
    expect(uptime(86_400 + 3600 * 4)).toBe("1 day 4 h");
    expect(uptime(3 * 86_400)).toBe("3 days 0 h");
  });

  it("names accounts: you, a contact, an @@name, else a short key", () => {
    const root = "ab".repeat(32);
    expect(whoIs({ me: true, contact_name: "", at_name: "", root })).toBe("You");
    expect(whoIs({ me: false, contact_name: "Dara", at_name: "dara", root })).toBe("Dara");
    expect(whoIs({ me: false, contact_name: "", at_name: "sokha", root })).toBe("@@sokha");
    expect(whoIs({ me: false, contact_name: "", at_name: "", root }, "vibol")).toBe("@@vibol");
    expect(whoIs({ me: false, contact_name: "", at_name: "", root })).toBe("Account abababab…abab");
    expect(shortKey("abc")).toBe("abc");
  });

  it("ages", () => {
    const now = 10 * 86_400_000;
    expect(ago(now - 5_000, now)).toBe("just now");
    expect(ago(now - 300_000, now)).toBe("5 min ago");
    expect(ago(now - 3 * 3_600_000, now)).toBe("3 h ago");
    expect(ago(now - 86_400_000, now)).toBe("1 day ago");
    expect(ago(now - 3 * 86_400_000, now)).toBe("3 days ago");
  });

  it("counts and percents", () => {
    expect(count(1204)).toBe("1,204");
    expect(percentOf(50, 200)).toBe("25 %");
    expect(percentOf(500, 200)).toBe("100 %");
    expect(percentOf(5, 0)).toBe("");
  });

  it("chart points fill the box", () => {
    expect(sparkPoints([], 100, 20)).toBe("");
    expect(sparkPoints([0, 10], 100, 20)).toBe("0,20 100,0");
    expect(sparkPoints([5], 100, 20)).toBe("0,0");
  });

  it("plain words for refusals and actions", () => {
    expect(refusalName("rate_limited")).toBe("Too many at once");
    expect(refusalName("odd_reason")).toBe("odd reason");
    const size = (n: number) => `${n} B`;
    expect(actionDone("clear_mailbox", { changed: 3, bytes: 90 }, size)).toBe("Removed 3 waiting messages (90 B).");
    expect(actionDone("clear_mailbox", { changed: 0, bytes: 0 }, size)).toBe("That mailbox was already empty.");
    expect(actionDone("prune", { changed: 1, bytes: 9 }, size)).toBe("Removed 1 expired item (9 B).");
  });
});

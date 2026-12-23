import { describe as d, expect, it } from "vitest";
import { describe } from "./connection";

const base = { online: true, home_relay: "https://relay.example.org/", relays: 2, mailboxes: 2, waiting: 0, relay_list_seq: 9 };

d("connection status", () => {
  it("says online, and how many messages wait", () => {
    expect(describe(base, true)).toMatchObject({ level: "ok", short: "Online" });
    expect(describe({ ...base, waiting: 3 }, true).short).toBe("Online · 3 waiting");
    expect(describe(base, true).long).toContain("relay.example.org");
  });

  it("says offline in plain words", () => {
    const off = describe({ ...base, online: false, home_relay: null }, true);
    expect(off.level).toBe("off");
    expect(off.long).toContain("internet");
    expect(describe(null, true).short).toBe("Starting…");
  });

  it("says connecting while it has no relay yet", () => {
    const none = { ...base, online: false, home_relay: null, relays: 0, relay_list_seq: null };
    expect(describe(none, true).short).toBe("Connecting…");
  });
});

import { describe, expect, it } from "vitest";
import { knownWallpaper, noteWallpaper, readAhead } from "./wallCache";

describe("wallCache", () => {
  it("remembers what was read and reads each chat once", async () => {
    const asked: string[] = [];
    await readAhead(["a", "b"], async (r) => {
      asked.push(r);
      return r === "a" ? "ocean" : "default";
    });
    await readAhead(["a", "b", "c"], async (r) => {
      asked.push(r);
      throw Error("offline");
    });
    expect(asked).toEqual(["a", "b", "c"]);
    expect(knownWallpaper("a")).toBe("ocean");
    expect(knownWallpaper("b")).toBe("default");
    expect(knownWallpaper("c")).toBeUndefined();
    noteWallpaper("c", "none");
    expect(knownWallpaper("c")).toBe("none");
  });
});

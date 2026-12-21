// The header bell mutes a chat for the chosen time, unmutes it, and closes with Escape
// (PROTOCOL §7.1.2). The app's commands are replaced, so nothing leaves this test.
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, expect, it, vi } from "vitest";

const { setMute } = vi.hoisted(() => ({ setMute: vi.fn(async () => {}) }));
vi.mock("../api", () => ({ api: { setMute }, errorText: (e: unknown) => String(e) }));

import { MUTE_FOREVER } from "../lib/mute";
import { MuteButton } from "./Mute";

afterEach(() => {
  cleanup();
  setMute.mockClear();
});

it("mutes for the chosen time and says so", async () => {
  const changed = vi.fn();
  render(() => <MuteButton root="aa" until={0} changed={changed} />);
  fireEvent.click(screen.getByRole("button", { name: "🔔 Mute" }));
  expect(screen.getByRole("menu", { name: "Mute notifications" })).toBeTruthy();
  const before = Date.now();
  fireEvent.click(screen.getByRole("menuitem", { name: "For 8 hours" }));
  await waitFor(() => expect(changed).toHaveBeenCalled());
  const [root, until] = setMute.mock.calls[0] as unknown as [string, number];
  expect(root).toBe("aa");
  expect(until).toBeGreaterThanOrEqual(before + 8 * 3_600_000);
  expect(screen.queryByRole("menu")).toBeNull();
});

it("mutes until turned back on, and unmutes", async () => {
  render(() => <MuteButton root="bb" until={0} changed={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "🔔 Mute" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Until I turn it back on" }));
  await waitFor(() => expect(setMute).toHaveBeenCalledWith("bb", MUTE_FOREVER));
  cleanup();

  render(() => <MuteButton root="bb" until={MUTE_FOREVER} changed={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "🔕 Muted" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "🔔 Unmute" }));
  await waitFor(() => expect(setMute).toHaveBeenCalledWith("bb", null));
});

it("closes with Escape", () => {
  render(() => <MuteButton root="cc" until={0} changed={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "🔔 Mute" }));
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("menu")).toBeNull();
  expect(setMute).not.toHaveBeenCalled();
});

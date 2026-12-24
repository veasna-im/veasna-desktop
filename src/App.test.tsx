import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Status } from "./api";

const api = vi.hoisted(() => ({
  status: vi.fn(),
  openAccount: vi.fn(),
  listProfiles: vi.fn(),
  switchProfile: vi.fn(),
  signOut: vi.fn(),
  onEvent: vi.fn(),
}));
vi.mock("./api", () => ({ api, errorText: (e: unknown) => String(e) }));
vi.mock("./screens/Onboarding", () => ({ Onboarding: () => <p>welcome</p> }));

let mounts = 0;
vi.mock("./screens/Main", () => ({
  Main: (props: { status: Status; refreshStatus: () => void }) => {
    mounts++;
    return <button onClick={() => props.refreshStatus()}>{props.status.name}</button>;
  },
}));

import { App } from "./App";

const open = (name: string, fingerprint: string): Status => ({
  account: true,
  open: true,
  name,
  fingerprint,
  backed_up: true,
  key_home: "keychain",
  removed: false,
});

beforeEach(() => {
  mounts = 0;
  vi.clearAllMocks();
  api.onEvent.mockResolvedValue(() => {});
});
afterEach(cleanup);

test("a refresh keeps the window; another account starts a new one", async () => {
  api.status.mockResolvedValueOnce(open("Alice", "1"));
  render(() => <App />);
  await screen.findByText("Alice");
  api.status.mockResolvedValueOnce(open("Alice L.", "1"));
  fireEvent.click(screen.getByText("Alice"));
  await screen.findByText("Alice L.");
  expect(mounts).toBe(1);
  api.status.mockResolvedValueOnce(open("Work", "2"));
  fireEvent.click(screen.getByText("Alice L."));
  await screen.findByText("Work");
  expect(mounts).toBe(2);
});

test("an account that can't be opened still lets the person open another", async () => {
  const closed = { ...open("", ""), open: false };
  api.status.mockResolvedValueOnce(closed).mockResolvedValueOnce(closed);
  api.openAccount.mockRejectedValueOnce("its key does not fit");
  api.listProfiles.mockResolvedValue([
    { id: "default", name: "Alice", fingerprint: "1", active: true },
    { id: "p_1", name: "Work", fingerprint: "2", active: false },
  ]);
  api.switchProfile.mockResolvedValue(undefined);
  render(() => <App />);
  api.status.mockResolvedValueOnce(open("Work", "2"));
  fireEvent.click(await screen.findByText("Open Work"));
  await waitFor(() => expect(api.switchProfile).toHaveBeenCalledWith("p_1"));
  await screen.findByText("Work");
  expect(screen.queryByText("Open Alice")).toBeNull();
});

test("a computer removed from the account says so and erases only when asked twice", async () => {
  const removed = { ...open("", ""), open: false, removed: true };
  api.status.mockResolvedValueOnce(open("Alice", "1")).mockResolvedValue(removed);
  api.listProfiles.mockResolvedValue([]);
  api.signOut.mockResolvedValue(undefined);
  render(() => <App />);
  await screen.findByText("Alice");
  api.onEvent.mock.calls[0]![0]({ kind: "removed", contact_hex: "", id: 0 });
  await screen.findByText("This computer was removed from your account");
  fireEvent.click(screen.getByText("Erase the account from this computer"));
  expect(api.signOut).not.toHaveBeenCalled();
  api.status.mockResolvedValue({ ...removed, account: false, removed: false });
  fireEvent.click(screen.getByText("Yes, erase"));
  await screen.findByText("welcome");
  expect(api.signOut).toHaveBeenCalledTimes(1);
});

test("starting on a computer that was removed doesn't show an error", async () => {
  api.status.mockResolvedValueOnce({ ...open("", ""), open: false });
  api.openAccount.mockRejectedValueOnce("removed");
  api.status.mockResolvedValue({ ...open("", ""), open: false, removed: true });
  api.listProfiles.mockResolvedValue([]);
  render(() => <App />);
  await screen.findByText("This computer was removed from your account");
});

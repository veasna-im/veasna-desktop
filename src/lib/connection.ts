// The connection status line, in plain words.
import type { Connection } from "../api";

export type Level = "ok" | "busy" | "off";

export interface ConnectionText {
  level: Level;
  /** A few words for the status line. */
  short: string;
  /** One or two sentences for the details. */
  long: string;
}

export function describe(c: Connection | null | undefined, lan: boolean): ConnectionText {
  if (!c) return { level: "busy", short: "Starting…", long: "Veasna Lite is starting." };
  const waiting =
    c.waiting === 0 ? "" : c.waiting === 1 ? " 1 message is waiting to be delivered." : ` ${c.waiting} messages are waiting to be delivered.`;
  if (c.online) {
    const host = c.home_relay ? new URL(c.home_relay).hostname : "a relay";
    const mail =
      c.mailboxes > 0
        ? " Messages sent while you're away are kept for you."
        : " Messages sent while you're away can't be kept for you right now.";
    return { level: "ok", short: c.waiting > 0 ? `Online · ${c.waiting} waiting` : "Online", long: `Connected through ${host}.${mail}${waiting}` };
  }
  if (c.relays === 0 && c.relay_list_seq === null) {
    return {
      level: "busy",
      short: "Connecting…",
      long: `Looking for the relays.${lan ? " Contacts on this network can still reach you." : ""}${waiting}`,
    };
  }
  return {
    level: "off",
    short: lan ? "Offline · this network only" : "Offline",
    long: `Can't reach a relay, so contacts on other networks can't reach you. Check the internet connection.${waiting}`,
  };
}

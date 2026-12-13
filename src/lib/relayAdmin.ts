// Relays you run (PROTOCOL §9.7): small pure helpers, tested in relayAdmin.test.ts.

/** "3 days 4 h", "2 h 5 min", "45 s". */
export function uptime(secs: number): string {
  const d = Math.floor(secs / 86_400);
  const h = Math.floor((secs % 86_400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d} ${d === 1 ? "day" : "days"} ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m} min`;
  return `${secs} s`;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86_400);
  return `${d} ${d === 1 ? "day" : "days"} ago`;
}

/** The first 8 and last 4 hex digits of a key. */
export function shortKey(hex: string): string {
  return hex.length > 16 ? `${hex.slice(0, 8)}…${hex.slice(-4)}` : hex;
}

/** Who an account on the relay is, as far as this computer knows. */
export function whoIs(row: { me: boolean; contact_name: string; at_name: string; root: string }, looked?: string): string {
  if (row.me) return "You";
  if (row.contact_name) return row.contact_name;
  const at = row.at_name || looked || "";
  if (at) return `@@${at}`;
  return `Account ${shortKey(row.root)}`;
}

/** "1,204". */
export function count(n: number): string {
  return n.toLocaleString("en-US");
}

/** A percent of a limit, or "" when there is no limit. */
export function percentOf(n: number, max: number): string {
  if (!max) return "";
  return `${Math.min(100, Math.round((n / max) * 100))} %`;
}

/** An SVG polyline for a small chart of `values` in a `w`×`h` box. */
export function sparkPoints(values: number[], w: number, h: number): string {
  if (values.length === 0) return "";
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? w / (values.length - 1) : 0;
  return values
    .map((v, i) => `${Math.round(i * step * 10) / 10},${Math.round((h - (v / max) * h) * 10) / 10}`)
    .join(" ");
}

/** Plain words for a reason the relay refused mail. */
export function refusalName(code: string): string {
  const names: Record<string, string> = {
    rate_limited: "Too many at once",
    full: "Mailbox full",
    no_pass: "Sender had no permission",
    blocked: "Account blocked",
    not_registered: "No such mailbox",
    invalid: "Unreadable",
    duplicate: "Sent twice",
    post_quantum: "Missing quantum-safe signature",
    intro_limit: "Too many first messages",
    intro_pending: "First message already waiting",
  };
  return names[code] ?? code.replace(/_/g, " ");
}

/** What an action did, in a sentence. */
export function actionDone(action: string, d: { changed: number; bytes: number }, size: (n: number) => string): string {
  switch (action) {
    case "clear_mailbox":
      return d.changed === 0 ? "That mailbox was already empty." : `Removed ${count(d.changed)} waiting ${d.changed === 1 ? "message" : "messages"} (${size(d.bytes)}).`;
    case "drop_mailbox":
      return "The mailbox is gone. The account makes a new one the next time it connects.";
    case "block_root":
      return "The account is blocked, and its mailbox is gone.";
    case "unblock_root":
      return "The account is unblocked.";
    case "block_endpoint":
      return "That device can no longer connect.";
    case "unblock_endpoint":
      return "That device can connect again.";
    case "reload":
      return "The relay read its allow lists and files again.";
    case "prune":
      return d.changed === 0 ? "Nothing was out of date." : `Removed ${count(d.changed)} expired ${d.changed === 1 ? "item" : "items"} (${size(d.bytes)}).`;
    case "revoke":
      return "That admin can no longer manage the relay.";
    default:
      return "Done.";
  }
}

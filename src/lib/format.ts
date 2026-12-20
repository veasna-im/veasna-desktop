// Small pure helpers, tested in format.test.ts.

/** "3.2 MB", "512 bytes". */
export function humanSize(n: number): string {
  if (n < 1024) return `${n} ${n === 1 ? "byte" : "bytes"}`;
  const units = ["KB", "MB", "GB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

/** "1.4 MB/s", "320 KB/s", or "" when speed isn't measured yet. */
export function humanSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return "";
  return `${humanSize(Math.round(bytesPerSec))}/s`;
}

/** A message time: the clock today, the day this week, the date before that. */
export function messageTime(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const today = new Date(now);
  const sameDay = d.toDateString() === today.toDateString();
  if (sameDay) return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (now - ms < 6 * 86_400_000) return d.toLocaleDateString(undefined, { weekday: "short" });
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** One or two letters for an avatar. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = [...parts[0]][0] ?? "?";
  const second = parts.length > 1 ? ([...parts[parts.length - 1]][0] ?? "") : "";
  return (first + second).toUpperCase();
}

/** The line under a contact's name in the list. */
export function preview(
  m: {
    text: string;
    deleted: boolean;
    outgoing: boolean;
    file: { file_name: string } | null;
    voice?: unknown;
    sticker?: unknown;
  } | null,
): string {
  if (!m) return "";
  const who = m.outgoing ? "You: " : "";
  if (m.deleted) return `${who}Message deleted`;
  if (m.voice) return `${who}🎤 Voice message`;
  if (m.sticker) return `${who}${m.text.trim()} Sticker`;
  if (m.file) return `${who}📎 ${m.file.file_name}`;
  return who + m.text.replace(/\s+/g, " ").slice(0, 80);
}

/** Two positions (1–24) to check on the backup screen, in order. */
export function wordsToCheck(count: number, random: () => number = Math.random): [number, number] {
  const a = Math.floor(random() * count);
  let b = Math.floor(random() * (count - 1));
  if (b >= a) b++;
  return a < b ? [a, b] : [b, a];
}

/** Compares a typed word with the real one, ignoring case and spaces. */
export function sameWord(typed: string, word: string): boolean {
  return typed.trim().toLowerCase() === word.toLowerCase();
}

/** Groups a fingerprint or safety number for reading aloud. */
export function grouped(s: string): string {
  return s.includes("-") || s.includes(" ") ? s : (s.match(/.{1,5}/g) ?? []).join(" ");
}

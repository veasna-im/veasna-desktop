// Muting a chat's notifications (PROTOCOL §7.1.2): the choices and the words for them.

/** "Until I turn it back on": 9999-01-01 (the same moment every Veasna and Nokor IM app uses). */
export const MUTE_FOREVER = 253_370_764_800_000;

/** The choices, longest last; `ms` null means until the person turns it back on. */
export const MUTE_CHOICES: { label: string; ms: number | null }[] = [
  { label: "For 1 hour", ms: 3_600_000 },
  { label: "For 8 hours", ms: 8 * 3_600_000 },
  { label: "For 2 days", ms: 2 * 86_400_000 },
  { label: "Until I turn it back on", ms: null },
];

/** When a choice ends, from `now`. */
export const muteUntil = (ms: number | null, now = Date.now()) => (ms === null ? MUTE_FOREVER : now + ms);

/** Whether a chat muted until `until` (0: never) is muted at `now`. */
export const isMuted = (until: number | undefined, now = Date.now()) => (until ?? 0) > now;

/** "Muted until 17:30", "Muted until 23 Dec, 09:00", or "Muted" for good; "" when not muted. */
export function mutedLabel(until: number | undefined, now = Date.now()): string {
  if (!isMuted(until, now)) return "";
  if (until! >= MUTE_FOREVER - 86_400_000) return "Muted";
  const d = new Date(until!);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === new Date(now).toDateString()) return `Muted until ${time}`;
  return `Muted until ${d.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
}

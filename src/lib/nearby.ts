// Words for Nearby: where a chat stands and what to show in the list.
import type { NearbyPerson } from "../api";

/** Emoji to pick from for your Nearby card. */
export const NEARBY_EMOJI = ["👋", "😀", "🌴", "🌸", "☕", "🎧", "📚", "🐘", "🚲", "⭐"];

/** One line under a person's name in the list. */
export function personLine(p: NearbyPerson): string {
  switch (p.status) {
    case "asked":
      return `Waved: “${p.wave_text}”`;
    case "waiting":
      return "You waved. Waiting for them to accept.";
    case "open":
      return p.last_text || "Chat open";
    default:
      if (p.shake_match) return "Shook at the same time";
      return p.here ? "Here now" : "Left";
  }
}

/** What the box at the bottom of a chat says, or "" when you can write. */
export function composerNote(p: NearbyPerson | undefined): string {
  if (!p) return "They left Nearby.";
  if (p.status === "waiting") return "You can write again once they accept your wave.";
  if (p.status === "asked") return "Accept their wave to chat.";
  if (!p.here && p.status !== "open") return "They left Nearby.";
  return "";
}

/** "12 min" left of a stay, or "" when not staying. */
export function stayLeft(untilMs: number, nowMs: number): string {
  if (untilMs <= nowMs) return "";
  return `${Math.max(1, Math.ceil((untilMs - nowMs) / 60000))} min`;
}

/** Waves first, then chats with the newest message first, then shake matches, then everyone else. */
export function sortPeople(people: NearbyPerson[]): NearbyPerson[] {
  const rank = (p: NearbyPerson) => (p.status === "asked" ? 0 : p.status === "new" ? (p.shake_match ? 2 : 3) : 1);
  return [...people].sort((a, b) => rank(a) - rank(b) || b.last_ms - a.last_ms || a.name.localeCompare(b.name));
}

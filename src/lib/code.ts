// Pairing codes as people type them: 8 digits, shown as "482 51973".

/** Keeps the digits, at most 8, and puts the space after the third. */
export function formatCode(typed: string): string {
  const d = typed.replace(/\D/g, "").slice(0, 8);
  return d.length > 3 ? `${d.slice(0, 3)} ${d.slice(3)}` : d;
}

export function codeComplete(typed: string): boolean {
  return typed.replace(/\D/g, "").length === 8;
}

/** "2:05" for the time left on a code. */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** A scanned QR code holds a contact link, or a link with spaces and line breaks around it. */
export function contactLinkIn(text: string): string | null {
  const t = text.trim();
  return /^[a-z][a-z0-9+.-]*:/i.test(t) && t.length > 20 && !/\s/.test(t) ? t : null;
}

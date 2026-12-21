// Chat wallpapers this window has already read, by chat root, so opening a chat paints its
// wallpaper in the same frame as its messages instead of after a read (issue: wallpaper pops in
// after switching chats). Picture wallpapers are decoded ahead of time for the same reason.

const seen = new Map<string, string>();
const pictures = new Map<string, HTMLImageElement>();
const PICTURE_LIMIT = 24;

/** The last wallpaper value read for a chat, or undefined when it was never read here. */
export function knownWallpaper(root: string): string | undefined {
  return seen.get(root);
}

/** Records a value read for a chat and gets its picture (if any) decoded in the background. */
export function noteWallpaper(root: string, value: string): void {
  seen.set(root, value);
  decodeAhead(value);
}

function decodeAhead(value: string): void {
  if (
    !value.startsWith("jpeg:") ||
    pictures.has(value) ||
    typeof Image === "undefined"
  )
    return;
  const bytes = Uint8Array.from(value.slice(5).match(/../g) ?? [], (h) =>
    parseInt(h, 16),
  );
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  const img = new Image();
  img.src = "data:image/jpeg;base64," + btoa(text);
  img.decode().catch(() => {});
  pictures.set(value, img);
  while (pictures.size > PICTURE_LIMIT)
    pictures.delete(pictures.keys().next().value as string);
}

/** Reads the wallpapers of chats not read yet, one at a time, so they are ready before opening. */
export async function readAhead(
  roots: string[],
  read: (root: string) => Promise<string>,
): Promise<void> {
  for (const root of roots) {
    if (seen.has(root)) continue;
    try {
      noteWallpaper(root, await read(root));
    } catch {
      /* the chat reads it again when opened */
    }
  }
}

// Voice message helpers that need no browser: picking a recording format, timing, bars.

/**
 * Formats the webview may record in, best first. AAC in MP4 plays everywhere (PROTOCOL §5.1); a
 * bare "audio/mp4" can mean Opus in MP4, which phones play less often than Opus in WebM.
 */
export const RECORD_TYPES = [
  "audio/mp4;codecs=mp4a.40.2",
  "audio/webm;codecs=opus",
  "audio/ogg;codecs=opus",
  "audio/mp4",
  "audio/webm",
];

/** The first type `supported` accepts, or "" to let the recorder choose. */
export function pickType(supported: (t: string) => boolean): string {
  return RECORD_TYPES.find((t) => supported(t)) ?? "";
}

/** 0:04, 1:05, 12:00. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** How many bars to draw for a recording of this length: 24 for short ones up to 56 for long. */
export function barCount(durationMs: number): number {
  return Math.round(
    Math.min(56, Math.max(24, 24 + (durationMs / 1000 - 2) * 1.5)),
  );
}

/** Reduces the 100 samples (0..31) to `n` bars by taking the loudest sample of each part. */
export function bars(waveform: number[], n: number): number[] {
  if (waveform.length === 0) return Array(n).fill(0);
  return Array.from({ length: n }, (_, i) => {
    const a = Math.floor((i * waveform.length) / n);
    const b = Math.max(a + 1, Math.floor(((i + 1) * waveform.length) / n));
    return Math.max(...waveform.slice(a, b));
  });
}

/** Playback speeds, cycled by the speed button. */
export const SPEEDS = [1, 1.5, 2];
export function nextSpeed(s: number): number {
  const i = SPEEDS.indexOf(s);
  return SPEEDS[(i + 1) % SPEEDS.length];
}

/** Bars in the live recording strip; one is added every 100 ms, so it shows the last ~3 s. */
export const LIVE_BARS = 32;

/**
 * Turns a microphone RMS reading (0..1, speech is usually 0.02..0.3) into a bar height 0..1.
 * The square root lifts quiet speech so the strip moves visibly while someone talks.
 */
export function liveLevel(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0) return 0;
  return Math.min(1, Math.sqrt(rms * 3));
}

/** Appends a level and keeps only the newest `max` (the strip scrolls in from the right). */
export function pushLevel(
  strip: number[],
  level: number,
  max = LIVE_BARS,
): number[] {
  const next =
    strip.length >= max ? strip.slice(strip.length - max + 1) : strip.slice();
  next.push(level);
  return next;
}

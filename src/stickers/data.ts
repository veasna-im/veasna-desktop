// Stickers (veasna-core PROTOCOL §5.6): the built-in packs the app carries, packs from Main Servers
// that this person added (kept on this device), recent and favourite stickers, and checked files.
import { createSignal } from "solid-js";
import { api, type Sticker } from "../api";

/** Built-in pack files, bundled by Vite (scripts/sync-stickers.py fills the folder). */
const builtinFiles = import.meta.glob("./builtin/*/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

interface BuiltinPack {
  id: string;
  version: number;
  title: { en: string; km?: string };
  icon: string;
  credit: string;
  licence: string;
  licence_url: string;
  stickers: {
    id: string;
    sha256: string;
    size: number;
    w: number;
    h: number;
    emoji: string[];
    keywords?: { en?: string[]; km?: string[] };
  }[];
}

/** One sticker of a pack, as the picker shows it. */
export interface PackSticker {
  id: string;
  sha256: string;
  size: number;
  w: number;
  h: number;
  emoji: string;
  keywords?: string[];
}

/** One pack in the picker: built-in, one from a Main Server, or a P2P pack (§5.6.3). */
export interface Pack {
  src: string;
  id: string;
  title: string;
  verified: boolean;
  icon: string;
  creator?: string;
  stickers: PackSticker[];
  /** A P2P pack: the relays that keep it (its stickers name them). */
  relays?: string[];
  /** A P2P pack: stickers a relay saw first from someone else. */
  copied?: string[];
}

const builtinIndex = Object.values(
  import.meta.glob("./builtin/builtin.json", {
    eager: true,
    import: "default",
  }),
)[0] as { packs: BuiltinPack[] } | undefined;
const builtinList: BuiltinPack[] = builtinIndex?.packs ?? [];

const builtin: Pack[] = builtinList.map((p) => ({
  src: "builtin",
  id: p.id,
  title: p.title.en,
  verified: true,
  icon: p.icon,
  stickers: p.stickers.map((s) => ({
    id: s.id,
    sha256: s.sha256,
    size: s.size,
    w: s.w,
    h: s.h,
    emoji: s.emoji[0] ?? "",
    keywords: [...s.emoji.slice(1), ...(s.keywords?.en ?? []), ...(s.keywords?.km ?? [])],
  })),
}));

/** The credit lines Settings shows for the built-in packs. */
export const builtinCredits = builtinList.map((p) => ({
  pack: p.title.en,
  credit: p.credit,
  licenceUrl: p.licence_url,
}));

export const builtinPacks = (): Pack[] => builtin;

/** What a message carries for a sticker of a pack. */
export const stickerRef = (pack: Pack, s: PackSticker): Sticker => ({
  src: pack.src,
  pack: pack.id,
  id: s.id,
  sha256: s.sha256,
  size: s.size,
  w: s.w,
  h: s.h,
  emoji: s.emoji,
  ...(pack.src.startsWith("p2p:") ? { relays: (pack.relays ?? []).slice(0, 2) } : {}),
});

/** The bundled file of a built-in sticker, only when the reference names exactly that file. */
export function builtinUrl(s: Sticker): string | null {
  const entry = builtin.find((p) => p.id === s.pack)?.stickers.find((x) => x.id === s.id);
  if (!entry || entry.sha256 !== s.sha256 || entry.size !== s.size || entry.w !== s.w || entry.h !== s.h) return null;
  return builtinFiles[`./builtin/${s.pack}/${s.id}.webp`] ?? null;
}

const urls = new Map<string, Promise<string | null>>();

/** A URL to show the sticker from, or null: then show its emoji. A fetched file is checked by the
 *  app's Rust side before it gets here. */
export function stickerUrl(s: Sticker): Promise<string | null> {
  if (s.src === "builtin") return Promise.resolve(builtinUrl(s));
  let u = urls.get(s.sha256);
  if (!u) {
    u = api.stickerFile(s).then(
      (x) => {
        if (!x) urls.delete(s.sha256);
        return x;
      },
      () => {
        urls.delete(s.sha256);
        return null;
      },
    );
    urls.set(s.sha256, u);
  }
  return u;
}

// ---- lists kept on this device

function readList<T>(key: string, ok: (x: unknown) => boolean): T[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(v) ? (v.filter(ok) as T[]) : [];
  } catch {
    return [];
  }
}

function writeList(key: string, list: unknown[]) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* a convenience on this device only */
  }
}

const isSticker = (x: unknown) =>
  !!x && typeof (x as Sticker).sha256 === "string" && typeof (x as Sticker).src === "string";
const RECENT_KEY = "stickers.recent";
const FAV_KEY = "stickers.favourites";
const ADDED_KEY = "stickers.added";
export const RECENT_MAX = 50;
export const FAV_MAX = 30;

const [recent, setRecent] = createSignal<Sticker[]>(readList(RECENT_KEY, isSticker));
const [favourites, setFavourites] = createSignal<Sticker[]>(readList(FAV_KEY, isSticker));
const [added, setAdded] = createSignal<Pack[]>(
  readList(ADDED_KEY, (x) => !!x && typeof (x as Pack).id === "string" && Array.isArray((x as Pack).stickers)),
);
export { added as addedPacks, favourites, recent };

export const sameSticker = (a: Sticker, b: Sticker) => a.src === b.src && a.pack === b.pack && a.id === b.id;

export function noteRecent(s: Sticker) {
  const list = [s, ...recent().filter((x) => !sameSticker(x, s))].slice(0, RECENT_MAX);
  setRecent(list);
  writeList(RECENT_KEY, list);
}

export const isFavourite = (s: Sticker) => favourites().some((x) => sameSticker(x, s));

export function toggleFavourite(s: Sticker) {
  const list = isFavourite(s) ? favourites().filter((x) => !sameSticker(x, s)) : [s, ...favourites()].slice(0, FAV_MAX);
  setFavourites(list);
  writeList(FAV_KEY, list);
}

export const isAdded = (src: string, id: string) => added().some((p) => p.src === src && p.id === id);

export function addPack(p: Pack) {
  const list = [...added().filter((x) => !(x.src === p.src && x.id === p.id)), p];
  setAdded(list);
  writeList(ADDED_KEY, list);
}

export function removePack(src: string, id: string) {
  const list = added().filter((x) => !(x.src === src && x.id === id));
  setAdded(list);
  writeList(ADDED_KEY, list);
}

/** A pack's description: the built-in index, the pack's public JSON on its server, or a P2P
 *  pack from the relays its stickers name (signature checked by the engine). */
export async function packOf(src: string, id: string, relays: string[] = []): Promise<Pack | null> {
  if (src === "builtin") return builtin.find((p) => p.id === id) ?? null;
  const own = mine().find((p) => p.src === src && p.id === id);
  if (own) return own;
  if (!src.startsWith("server:") && !src.startsWith("p2p:")) return null;
  try {
    return parsePack(src, await api.stickerPack(src, id, relays));
  } catch {
    return null;
  }
}

/** A server's pack JSON (`GET /stickers/p/<pack>`) as a picker pack; null when it isn't one. */
export function parsePack(src: string, text: string): Pack | null {
  try {
    const v = JSON.parse(text) as {
      id?: unknown;
      title?: unknown;
      verified?: unknown;
      icon?: unknown;
      creator?: unknown;
      stickers?: unknown;
      relays?: unknown;
      copied?: unknown;
    };
    const strings = (x: unknown) => (Array.isArray(x) ? x.filter((k) => typeof k === "string").map(String) : []);
    if (typeof v.id !== "string" || !Array.isArray(v.stickers)) return null;
    const stickers = (v.stickers as Record<string, unknown>[])
      .filter((s) => typeof s.id === "string" && typeof s.sha256 === "string" && typeof s.size === "number")
      .map((s) => ({
        id: s.id as string,
        sha256: s.sha256 as string,
        size: s.size as number,
        w: Number(s.w) || 512,
        h: Number(s.h) || 512,
        emoji: typeof s.emoji === "string" ? s.emoji : "",
        keywords: Array.isArray(s.keywords)
          ? (s.keywords as unknown[]).filter((k) => typeof k === "string").map(String)
          : [],
      }));
    return {
      src,
      id: v.id,
      title: typeof v.title === "string" && v.title ? v.title : v.id,
      verified: v.verified === true,
      icon: typeof v.icon === "string" ? v.icon : (stickers[0]?.id ?? ""),
      creator: typeof v.creator === "string" && v.creator ? v.creator : undefined,
      stickers,
      ...(src.startsWith("p2p:") ? { relays: strings(v.relays), copied: strings(v.copied) } : {}),
    };
  } catch {
    return null;
  }
}

/** Stickers of these packs whose emoji, id or keywords match `q` (a word or one emoji). */
export function matchStickers(packs: Pack[], q: string, limit = 40): Sticker[] {
  const t = q.trim().toLowerCase();
  if (!t) return [];
  const out: Sticker[] = [];
  for (const p of packs) {
    for (const s of p.stickers) {
      if (s.emoji === t || s.id.includes(t) || (s.keywords ?? []).some((k) => k.toLowerCase().startsWith(t))) {
        out.push(stickerRef(p, s));
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}

/** Text that is one emoji (with its modifiers), for sticker suggestions while typing. */
export function singleEmoji(text: string): string | null {
  const t = text.trim();
  if (!t || t.length > 16) return null;
  const segs = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(t)];
  return segs.length === 1 && /\p{Extended_Pictographic}/u.test(t) ? t : null;
}

// ---- this person's own P2P packs (§5.6.3), kept by the engine

const [mine, setMine] = createSignal<Pack[]>([]);
export { mine as minePacks };

/** Reads this person's own packs (the engine also hands them to their relays again). */
export async function loadMine(): Promise<void> {
  try {
    const list = await api.myStickerPacks();
    setMine(
      list
        .map((t) => {
          try {
            const v = JSON.parse(t) as { src?: unknown };
            return typeof v.src === "string" ? parsePack(v.src, t) : null;
          } catch {
            return null;
          }
        })
        .filter((p): p is Pack => !!p),
    );
  } catch {
    /* no packs, or not signed in yet */
  }
}

/** A pack id from a title: lowercase letters, digits and dashes, plus a short random tail. */
export function packIdFor(title: string): string {
  const base = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const tail = Math.random().toString(36).slice(2, 6);
  return `${base || "pack"}-${tail}`;
}

// Stickers (veasna-core PROTOCOL §5.6): the sticker in a message, the sticker panel by the message
// box and the pack sheet (look at a pack, send from it, add or remove it).
import { For, Show, createMemo, createResource, createSignal, onCleanup, onMount } from "solid-js";
import { open } from "@tauri-apps/plugin-dialog";
import { api, type Sticker } from "../api";
import {
  addPack,
  addedPacks,
  builtinPacks,
  favourites,
  isAdded,
  isFavourite,
  loadMine,
  matchStickers,
  minePacks,
  packIdFor,
  noteRecent,
  packOf,
  recent,
  removePack,
  stickerRef,
  stickerUrl,
  toggleFavourite,
  type Pack,
} from "./data";

/** One sticker picture: its checked file, or its emoji while there is none. */
export function StickerImage(props: { sticker: Sticker; size?: "message" | "cell" }) {
  const [url] = createResource(() => props.sticker, stickerUrl);
  return (
    <Show
      when={url()}
      fallback={
        <span
          class={`sticker-emoji ${props.size ?? "message"}`}
          role="img"
          aria-label={`Sticker ${props.sticker.emoji}`}
        >
          {props.sticker.emoji}
        </span>
      }
    >
      {(u) => (
        <img
          class={`sticker-img ${props.size ?? "message"}`}
          src={u()}
          alt={`Sticker ${props.sticker.emoji}`}
          draggable={false}
        />
      )}
    </Show>
  );
}

/** A sticker message: the picture alone, 160 px; activating it opens its pack. */
export function StickerBubble(props: { sticker: Sticker; onOpenPack: (s: Sticker) => void }) {
  return (
    <button
      type="button"
      class="sticker-message"
      aria-label={`Sticker ${props.sticker.emoji}. Show its pack`}
      title="Show this sticker's pack"
      onClick={() => props.onOpenPack(props.sticker)}
    >
      <StickerImage sticker={props.sticker} />
    </button>
  );
}

const keyOf = (p: Pack) => `${p.src}|${p.id}`;

/** The sticker panel above the message box: Recent, Favourites, each pack, and search. */
export function StickerPicker(props: {
  onPick: (s: Sticker) => void;
  onOpenPack: (src: string, pack: string, relays?: string[]) => void;
  onClose: () => void;
}) {
  let panel!: HTMLDivElement;
  let search!: HTMLInputElement;
  const [query, setQuery] = createSignal("");
  const packs = createMemo(() => [...builtinPacks(), ...minePacks(), ...addedPacks()]);
  const [making, setMaking] = createSignal(false);
  void loadMine();
  const [tab, setTab] = createSignal(
    recent().length ? "recent" : keyOf(builtinPacks()[0] ?? ({ src: "", id: "" } as Pack)),
  );
  const current = () => packs().find((p) => keyOf(p) === tab());
  const shown = createMemo(() => {
    const q = query().trim();
    if (q) return matchStickers(packs(), q);
    if (tab() === "recent") return recent();
    if (tab() === "favourites") return favourites();
    const p = current();
    return p ? p.stickers.map((s) => stickerRef(p, s)) : [];
  });

  onMount(() => {
    search.focus();
    const away = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!panel.contains(t) && !t.closest(".sticker-toggle") && !t.closest(".sticker-sheet")) props.onClose();
    };
    window.addEventListener("mousedown", away, true);
    onCleanup(() => window.removeEventListener("mousedown", away, true));
  });
  const pick = (s: Sticker) => {
    noteRecent(s);
    props.onPick(s);
  };

  return (
    <div
      ref={panel}
      class="sticker-panel"
      role="dialog"
      aria-label="Stickers"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          props.onClose();
        }
      }}
    >
      <label for="sticker-search" class="visually-hidden">
        Search stickers
      </label>
      <input
        id="sticker-search"
        ref={search}
        type="search"
        placeholder="Search stickers: a word or an emoji"
        value={query()}
        onInput={(e) => setQuery(e.currentTarget.value)}
      />
      <Show when={!query().trim()}>
        <div class="sticker-tabs" role="tablist" aria-label="Sticker packs">
          <button
            type="button"
            role="tab"
            class="sticker-tab"
            aria-selected={tab() === "recent"}
            title="Recent"
            aria-label="Recent"
            onClick={() => setTab("recent")}
          >
            🕘
          </button>
          <button
            type="button"
            role="tab"
            class="sticker-tab"
            aria-selected={tab() === "favourites"}
            title="Favourites"
            aria-label="Favourites"
            onClick={() => setTab("favourites")}
          >
            ⭐
          </button>
          <For each={packs()}>
            {(p) => {
              const icon = p.stickers.find((s) => s.id === p.icon) ?? p.stickers[0];
              return (
                <button
                  type="button"
                  role="tab"
                  class="sticker-tab"
                  aria-selected={tab() === keyOf(p)}
                  title={p.title}
                  aria-label={p.title}
                  onClick={() => setTab(keyOf(p))}
                >
                  <Show when={icon} fallback={<span aria-hidden="true">🗂</span>}>
                    {(s) => <StickerImage sticker={stickerRef(p, s())} size="cell" />}
                  </Show>
                </button>
              );
            }}
          </For>
        </div>
      </Show>
      <Show when={!query().trim() && current()}>
        {(p) => (
          <div class="sticker-pack-head">
            <span class="sticker-pack-title">{p().title}</span>
            <button type="button" class="link small" onClick={() => props.onOpenPack(p().src, p().id, p().relays)}>
              About this pack
            </button>
          </div>
        )}
      </Show>
      <ul class="sticker-grid" aria-label={query().trim() ? "Matching stickers" : "Stickers"}>
        <For each={shown()}>
          {(s) => (
            <li class="sticker-cell">
              <button
                type="button"
                class="sticker-pick"
                aria-label={`Send sticker ${s.emoji}`}
                title={`Send ${s.emoji}`}
                onClick={() => pick(s)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  toggleFavourite(s);
                }}
              >
                <StickerImage sticker={s} size="cell" />
              </button>
              <button
                type="button"
                class="sticker-fav"
                aria-pressed={isFavourite(s)}
                aria-label={isFavourite(s) ? `Remove ${s.emoji} from favourites` : `Add ${s.emoji} to favourites`}
                title={isFavourite(s) ? "Remove from favourites" : "Add to favourites"}
                onClick={() => toggleFavourite(s)}
              >
                {isFavourite(s) ? "★" : "☆"}
              </button>
            </li>
          )}
        </For>
      </ul>
      <div class="sticker-panel-foot">
        <button type="button" class="link small" onClick={() => setMaking(true)}>
          Make a sticker pack
        </button>
      </div>
      <Show when={making()}>
        <MakePack onClose={() => setMaking(false)} />
      </Show>
      <Show when={shown().length === 0}>
        <p class="muted small sticker-empty">
          {query().trim()
            ? "No stickers match. Try another word or emoji."
            : tab() === "recent"
              ? "Stickers you send show here."
              : tab() === "favourites"
                ? "Select ☆ on a sticker to keep it here."
                : "This pack has no stickers."}
        </p>
      </Show>
    </div>
  );
}

/** One pack: its stickers (select one to send it) and Add / Remove for packs from a server. */
export function PackSheet(props: {
  src: string;
  pack: string;
  relays?: string[];
  onSend: (s: Sticker) => void;
  onClose: () => void;
}) {
  let dialog!: HTMLDialogElement;
  const [info] = createResource(
    () => ({ src: props.src, pack: props.pack, relays: props.relays ?? [] }),
    (c) => packOf(c.src, c.pack, c.relays),
  );
  const [editing, setEditing] = createSignal(false);
  const isMine = () => minePacks().some((p) => p.src === props.src && p.id === props.pack);
  onMount(() => dialog.showModal());
  const close = () => {
    dialog.close();
    props.onClose();
  };
  const host = () => (props.src.startsWith("server:") ? props.src.slice(7) : "");
  const where = (p: Pack) =>
    p.src === "builtin"
      ? "Built into the app."
      : p.src.startsWith("p2p:")
        ? `${p.stickers.length} stickers · ${isMine() ? "your pack, kept by your relays" : "made by a person, kept by their relays"}`
        : `${p.stickers.length} stickers${p.creator ? ` by @${p.creator}` : ""} · from ${host()}${p.verified ? ", verified there" : ""}`;

  return (
    <dialog ref={dialog} class="sticker-sheet" aria-labelledby="pack-title" onCancel={() => props.onClose()}>
      <Show
        when={info()}
        fallback={<p class="muted">{info.loading ? "Loading the pack…" : "This pack isn't available."}</p>}
      >
        {(p) => (
          <>
            <h2 id="pack-title">
              {p().title}
              {p().verified && p().src !== "builtin" ? " ✔︎" : ""}
            </h2>
            <p class="muted small">{where(p())}</p>
            <Show when={(p().copied ?? []).length > 0}>
              <p class="notice warn small" role="note">
                {(p().copied ?? []).length === 1 ? "1 sticker" : `${(p().copied ?? []).length} stickers`} in this pack
                were first published by someone else (marked ⚠). The pack's maker may have copied them.
              </p>
            </Show>
            <ul class="sticker-grid sheet" aria-label={`Stickers of ${p().title}`}>
              <For each={p().stickers}>
                {(s) => (
                  <li class="sticker-cell">
                    <button
                      type="button"
                      class="sticker-pick"
                      aria-label={`Send sticker ${s.emoji}`}
                      onClick={() => {
                        const r = stickerRef(p(), s);
                        noteRecent(r);
                        props.onSend(r);
                        close();
                      }}
                    >
                      <StickerImage sticker={stickerRef(p(), s)} size="cell" />
                    </button>
                    <Show when={(p().copied ?? []).includes(s.id)}>
                      <span class="sticker-copied" title="First published by someone else" aria-label="First published by someone else">
                        ⚠
                      </span>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
            <div class="form-actions">
              <Show when={isMine()}>
                <button type="button" onClick={() => setEditing(true)}>
                  Edit pack
                </button>
              </Show>
              <Show when={p().src !== "builtin" && !isMine()}>
                <button
                  type="button"
                  class={isAdded(p().src, p().id) ? "" : "primary"}
                  onClick={() => (isAdded(p().src, p().id) ? removePack(p().src, p().id) : addPack(p()))}
                >
                  {isAdded(p().src, p().id) ? "Remove pack" : "Add pack"}
                </button>
              </Show>
              <button type="button" onClick={close}>
                Close
              </button>
            </div>
          </>
        )}
      </Show>
      <Show when={editing() && info()}>
        {(p) => <MakePack pack={p()} onClose={() => setEditing(false)} />}
      </Show>
      <Show when={!info()}>
        <div class="form-actions">
          <button type="button" onClick={close}>
            Close
          </button>
        </div>
      </Show>
    </dialog>
  );
}

interface Draft {
  id: string;
  webp: string;
  w: number;
  h: number;
  emoji: string;
  keywords: string;
}

const MAX_PACK = 100;

/** Remembers the maker's "Cut out the subject" choice; on unless turned off. */
const CUTOUT_KEY = "veasna.stickers.cutout";

/** The sticker maker (PROTOCOL §5.6.3): pick pictures, give each an emoji, publish the pack to
 *  your relays. With `pack`, edits one of your packs (a new version). */
export function MakePack(props: { pack?: Pack; onClose: () => void }) {
  let dialog!: HTMLDialogElement;
  // The pack is fixed while the dialog is open.
  // eslint-disable-next-line solid/reactivity
  const [title, setTitle] = createSignal(props.pack?.title ?? "");
  const [drafts, setDrafts] = createSignal<Draft[]>([]);
  const [busy, setBusy] = createSignal("");
  const [error, setError] = createSignal("");
  const [done, setDone] = createSignal(false);
  // Cut out the subject: on by default where this computer can (macOS 14 and later); none elsewhere.
  const [canCut] = createResource(() => api.stickerCutoutAvailable().catch(() => false));
  const [cutout, setCutout] = createSignal(localStorage.getItem(CUTOUT_KEY) !== "0");
  onMount(async () => {
    dialog.showModal();
    const p = props.pack;
    if (!p) return;
    setBusy("Loading your pack…");
    const list: Draft[] = [];
    for (const s of p.stickers) {
      const url = await stickerUrl(stickerRef(p, s));
      const b64 = url?.startsWith("data:image/webp;base64,") ? url.slice(23) : "";
      if (b64) list.push({ id: s.id, webp: b64, w: s.w, h: s.h, emoji: s.emoji, keywords: (s.keywords ?? []).join(", ") });
    }
    setDrafts(list);
    setBusy("");
  });
  const close = () => {
    dialog.close();
    props.onClose();
  };
  const addPictures = async () => {
    setError("");
    const picked = await open({
      multiple: true,
      filters: [{ name: "Pictures", extensions: ["png", "jpg", "jpeg", "gif", "webp"] }],
    });
    const paths = Array.isArray(picked) ? picked : picked ? [picked] : [];
    const room = MAX_PACK - drafts().length;
    if (!paths.length || room <= 0) return;
    setBusy("Making stickers…");
    try {
      const made = await api.makeStickers(paths.slice(0, room), !!canCut() && cutout());
      const bad = made.filter((m) => m.error);
      const list = [...drafts()];
      for (const m of made) {
        if (m.error) continue;
        list.push({ id: "", webp: m.webp, w: m.w, h: m.h, emoji: "", keywords: "" });
        list[list.length - 1].id = (() => {
          const used = new Set(list.map((d) => d.id));
          let n = list.length;
          while (used.has(`s${n}`)) n++;
          return `s${n}`;
        })();
      }
      setDrafts(list);
      if (bad.length) setError(`Couldn't use ${bad.map((b) => b.name).join(", ")}: ${bad[0].error}`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  };
  const update = (i: number, change: Partial<Draft>) =>
    setDrafts(drafts().map((d, j) => (j === i ? { ...d, ...change } : d)));
  const ready = () =>
    title().trim().length > 0 && drafts().length > 0 && drafts().every((d) => d.emoji.trim().length > 0) && !busy();
  const publish = async () => {
    setError("");
    setBusy("Publishing to your relays…");
    try {
      const id = props.pack?.id ?? packIdFor(title());
      await api.publishStickerPack(
        id,
        title().trim(),
        drafts()[0]?.id ?? "",
        drafts().map((d) => ({
          id: d.id,
          webp: d.webp,
          emoji: d.emoji.trim(),
          keywords: d.keywords
            .split(",")
            .map((k) => k.trim())
            .filter(Boolean)
            .slice(0, 8),
        })),
      );
      await loadMine();
      setDone(true);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  };
  const takeDown = async () => {
    if (!props.pack) return;
    setBusy("Taking the pack down…");
    try {
      await api.removeStickerPack(props.pack.id);
      await loadMine();
      close();
    } catch (e) {
      setError(String(e));
      setBusy("");
    }
  };

  return (
    <dialog ref={dialog} class="sticker-sheet sticker-maker" aria-labelledby="maker-title" onCancel={() => props.onClose()}>
      <h2 id="maker-title">{props.pack ? "Edit your pack" : "Make a sticker pack"}</h2>
      <Show
        when={!done()}
        fallback={
          <>
            <p>Your pack is published. Anyone you send its stickers to can see them and add the pack.</p>
            <div class="form-actions">
              <button type="button" class="primary" onClick={close}>
                Done
              </button>
            </div>
          </>
        }
      >
        <p class="muted small">
          Pick pictures (PNG, JPEG, GIF or WebP); each becomes a 512 px sticker. Give each one an emoji. Your relays
          keep the pack while people use it. Only publish pictures you may share.
        </p>
        <label for="pack-title-input">Pack name</label>
        <input
          id="pack-title-input"
          type="text"
          maxLength={64}
          value={title()}
          onInput={(e) => setTitle(e.currentTarget.value)}
          placeholder="My stickers"
        />
        <ul class="sticker-maker-list" aria-label="Stickers in this pack">
          <For each={drafts()}>
            {(d, i) => (
              <li class="sticker-maker-row">
                <img class="sticker-img cell" src={`data:image/webp;base64,${d.webp}`} alt={`Sticker ${i() + 1}`} />
                <div class="sticker-maker-fields">
                  <label for={`emoji-${i()}`}>Emoji</label>
                  <input
                    id={`emoji-${i()}`}
                    type="text"
                    maxLength={16}
                    value={d.emoji}
                    onInput={(e) => update(i(), { emoji: e.currentTarget.value })}
                    aria-invalid={d.emoji.trim() ? undefined : "true"}
                    placeholder="😀"
                  />
                  <label for={`words-${i()}`}>Search words (optional, comma separated)</label>
                  <input
                    id={`words-${i()}`}
                    type="text"
                    value={d.keywords}
                    onInput={(e) => update(i(), { keywords: e.currentTarget.value })}
                    placeholder="happy, smile"
                  />
                </div>
                <button
                  type="button"
                  class="link small"
                  aria-label={`Remove sticker ${i() + 1}`}
                  onClick={() => setDrafts(drafts().filter((_, j) => j !== i()))}
                >
                  Remove
                </button>
              </li>
            )}
          </For>
        </ul>
        <Show when={canCut()}>
          <label class="check">
            <input
              type="checkbox"
              checked={cutout()}
              onChange={(e) => {
                setCutout(e.currentTarget.checked);
                localStorage.setItem(CUTOUT_KEY, e.currentTarget.checked ? "1" : "0");
              }}
            />
            Cut out the subject
          </label>
          <p class="muted small">
            Removes the background from new pictures on this computer. When nothing stands out, the whole picture is
            used.
          </p>
        </Show>
        <p class="muted small" aria-live="polite">
          {busy() || `${drafts().length} of ${MAX_PACK} stickers`}
        </p>
        <Show when={error()}>
          <p class="notice error small" role="alert">
            {error()}
          </p>
        </Show>
        <div class="form-actions">
          <button type="button" onClick={addPictures} disabled={!!busy() || drafts().length >= MAX_PACK}>
            Add pictures
          </button>
          <Show when={props.pack}>
            <button type="button" class="danger" onClick={takeDown} disabled={!!busy()}>
              Take down pack
            </button>
          </Show>
          <button type="button" class="primary" onClick={publish} disabled={!ready()}>
            {props.pack ? "Publish changes" : "Publish pack"}
          </button>
          <button type="button" onClick={close}>
            Cancel
          </button>
        </div>
      </Show>
    </dialog>
  );
}

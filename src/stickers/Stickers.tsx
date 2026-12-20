// Stickers (veasna-core PROTOCOL §5.6): the sticker in a message, the sticker panel by the message
// box and the pack sheet (look at a pack, send from it, add or remove it).
import { For, Show, createMemo, createResource, createSignal, onCleanup, onMount } from "solid-js";
import type { Sticker } from "../api";
import {
  addPack,
  addedPacks,
  builtinPacks,
  favourites,
  isAdded,
  isFavourite,
  matchStickers,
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
  onOpenPack: (src: string, pack: string) => void;
  onClose: () => void;
}) {
  let panel!: HTMLDivElement;
  let search!: HTMLInputElement;
  const [query, setQuery] = createSignal("");
  const packs = createMemo(() => [...builtinPacks(), ...addedPacks()]);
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
      if (!panel.contains(t) && !t.closest(".sticker-toggle")) props.onClose();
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
            <button type="button" class="link small" onClick={() => props.onOpenPack(p().src, p().id)}>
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
export function PackSheet(props: { src: string; pack: string; onSend: (s: Sticker) => void; onClose: () => void }) {
  let dialog!: HTMLDialogElement;
  const [info] = createResource(
    () => ({ src: props.src, pack: props.pack }),
    (c) => packOf(c.src, c.pack),
  );
  onMount(() => dialog.showModal());
  const close = () => {
    dialog.close();
    props.onClose();
  };
  const host = () => (props.src.startsWith("server:") ? props.src.slice(7) : "");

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
            <p class="muted small">
              {p().src === "builtin"
                ? "Built into the app."
                : `${p().stickers.length} stickers${p().creator ? ` by @${p().creator}` : ""} · from ${host()}${p().verified ? ", verified there" : ""}`}
            </p>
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
                  </li>
                )}
              </For>
            </ul>
            <div class="form-actions">
              <Show when={p().src !== "builtin"}>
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

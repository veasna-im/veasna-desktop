import { chatSurface } from "../ui/Appearance";
import { knownWallpaper, noteWallpaper } from "../lib/wallCache";
// One chat: its messages, pinned bar, staged attachments, drag-drop, and the composer.
// A pending request shows accept / block instead.
import { createEffect, createMemo, createResource, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { open, save } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { albumLabel, albumOf, columns, rows } from "../lib/album";
import { api, errorText, type Contact, type FileInfo, type Message, type Sticker, type TransferEvent } from "../api";
import { humanSize, humanSpeed, messageTime } from "../lib/format";
import { directNote, onItsWay } from "../lib/files";
import { isPhoto, sendMode } from "../lib/staging";
import { sendStaged, type Attachment } from "../lib/sendStaged";
import { Avatar } from "../ui/Avatar";
import { Badges } from "../ui/Badges";
import { RichText } from "../ui/RichText";
import { StatusIcon, tickOf } from "../ui/StatusIcon";
import { Recorder, VoicePlayer } from "../ui/Voice";
import { Forward } from "./Forward";
import { memberLine, nameHue, roleOf, runPlaces, senderName } from "../lib/group";
import { MuteButton } from "../ui/Mute";
import { statusLine, type ContactStatus } from "../lib/status";
import { Loads, sideFor, whenNear } from "../lib/lazy";
import { thumbUrl } from "../lib/media";
import { MediaFrame } from "../ui/MediaFrame";
import { Player } from "../ui/Player";
import { PackSheet, StickerBubble, StickerImage, StickerPicker } from "../stickers/Stickers";
import { builtinPacks, matchStickers, noteRecent, singleEmoji } from "../stickers/data";

const REACTIONS = ["👍", "❤️", "😂", "😮", "🙏"];
const MAX_STAGED = 10;

type StagedItem =
  | {
      id: number;
      kind: "path";
      path: string;
      name: string;
      size: number;
      mime_type: string;
      thumb_url: string | null;
      /** The app sends it as a photo: drawn again, smaller, without its tags. */
      photo: boolean;
      /** A video the app makes smaller before sending (lib/sendStaged.ts). */
      video: boolean;
    }
  | {
      id: number;
      kind: "blob";
      name: string;
      size: number;
      mime_type: string;
      dataB64: string;
      thumb_url: string | null;
      photo: boolean;
    };

/** The video playing in the window now, if any (ui/Player.tsx). */
const [playing, setPlaying] = createSignal<Message | null>(null);
/** A file that plays in the window: a video. */
const playable = (f: FileInfo | null | undefined) => !!f?.mime_type.startsWith("video/");

/** Opens a received file with the system's own app. */
async function openFile(m: Message, fail: (text: string) => void) {
  try {
    await api.openFile(m.id);
  } catch (e) {
    fail(errorText(e));
  }
}

/** Pictures open a few at a time, only near the screen (lib/lazy.ts). */
const loads = new Loads();

/** Called when a picture has appeared: `box` is its message part, `before` its height until then. */
type Loaded = (box: HTMLElement, before: number) => void;

/**
 * A picture of message `id()` (false: none, or not here yet) that opens only when `box()` comes
 * near the screen, at the size `side` CSS pixels at most. A load that scrolled away before its
 * turn doesn't happen.
 */
function lazyPicture(id: () => number | false, box: () => HTMLElement | undefined, side: number, loaded: Loaded) {
  const [src, setSrc] = createSignal<string | null>(null);
  let near = false;
  let before = 0;
  let cancel: (() => void) | null = null;
  const start = () => {
    const mid = id();
    const el = box();
    if (!near || !mid || !el || src() || cancel) return;
    cancel = loads.add(async () => {
      try {
        const url = await api.picture(mid, sideFor(side, side, window.devicePixelRatio));
        if (url) {
          before = el.offsetHeight;
          setSrc(url);
        }
      } finally {
        cancel = null;
      }
    });
  };
  onMount(() => {
    const el = box();
    if (!el) return;
    const stop = whenNear(el, (v) => {
      near = v;
      if (v) start();
      else if (cancel) {
        cancel();
        cancel = null;
      }
    });
    onCleanup(() => {
      stop();
      cancel?.();
    });
  });
  // The file arrived while its message was already on screen.
  createEffect(on(id, start, { defer: true }));
  /** For the picture's `onLoad`: it has its size now. */
  const shown = () => {
    const el = box();
    if (el) loaded(el, before);
  };
  return [src, shown] as const;
}

function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === "string" ? reader.result : "";
      const comma = res.indexOf(",");
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(new Error("Could not read the pasted file."));
    reader.readAsDataURL(file);
  });
}

function snippetOf(m: Message): string {
  if (m.deleted) return "Message deleted";
  if (m.voice) return "Voice message";
  if (m.sticker) return `${m.text.trim()} Sticker`;
  if (m.text.trim()) return m.text.trim().replace(/\s+/g, " ");
  if (m.file) return m.file.file_name;
  return "";
}

export function Chat(props: {
  contact: Contact;
  contacts: Contact[];
  tick: number;
  back: () => void;
  changed: () => void;
  openProfile: () => void;
  /** Opens a group member's profile (their name or picture above or beside a message). */
  openPerson?: (rootHex: string) => void;
}) {
  const root = () => props.contact.root_hex;
  const [paper] = createResource(() => [root(), props.tick] as const, async ([id]) => {
    try {
      const value = await api.wallpaper(id);
      noteWallpaper(id, value);
      return { id, value };
    } catch { return undefined; }
  });
  // The wallpaper read for this chat, or the one read earlier (ahead of opening): never the
  // default first while the read runs.
  const wall = () => {
    const p = paper();
    return p?.id === root() ? p.value : knownWallpaper(root());
  };
  const group = () => props.contact.group;
  /** Who wrote a message, for the line above it and screen readers. */
  const from = (m: Message) => {
    const g = group();
    return g ? senderName(g, m) : m.outgoing ? "You" : props.contact.name;
  };
  const [messages, { refetch }] = createResource(root, (r) => api.messages(r));
  const shownRows = createMemo(() => rows(messages() ?? []));
  /** Groups: the name on the first message of one person's run, their picture beside the last. */
  const places = createMemo(() => runPlaces(shownRows()));
  /** A member's picture, when they are one of your contacts. */
  const pictureOf = (hex: string) => props.contacts.find((c) => c.root_hex === hex)?.avatar ?? null;
  const [pinned, { refetch: refetchPinned }] = createResource(root, (r) => api.pinnedMessages(r));

  // PROTOCOL §9.8: online / last seen for a 1:1 chat, asked again every minute while it's open.
  const [status, setStatus] = createSignal<ContactStatus | undefined>();
  createEffect(
    on(root, (r) => {
      setStatus(undefined);
      if (group() || props.contact.state !== "approved") return;
      const ask = () =>
        api.contactStatuses([r]).then(
          (l) => setStatus(l[0]),
          () => {},
        );
      void ask();
      const t = setInterval(ask, 60_000);
      onCleanup(() => clearInterval(t));
    }),
  );

  const [text, setText] = createSignal("");
  const [replyTo, setReplyTo] = createSignal<Message | null>(null);
  const [editing, setEditing] = createSignal<Message | null>(null);
  const [error, setError] = createSignal("");
  const [forwarding, setForwarding] = createSignal<Message | null>(null);
  // The message whose actions (reply, react, pin, edit, delete) are open.
  const [actionsFor, setActionsFor] = createSignal<number | null>(null);
  const [recording, setRecording] = createSignal(false);
  /** The sticker panel by the message box, and a pack open in its sheet (PROTOCOL §5.6). */
  const [stickersOpen, setStickersOpen] = createSignal(false);
  const [packSheet, setPackSheet] = createSignal<{ src: string; pack: string; relays?: string[] } | null>(null);
  /** Built-in stickers for a lone emoji typed in the message box. */
  const emojiStickers = createMemo(() => {
    const e = singleEmoji(text());
    return e && !editing() ? matchStickers(builtinPacks(), e, 12).filter((s) => s.emoji === e) : [];
  });
  const [flashId, setFlashId] = createSignal<number | null>(null);
  const [pinIndex, setPinIndex] = createSignal(0);
  const [staged, setStaged] = createSignal<StagedItem[]>([]);
  const [sending, setSending] = createSignal(false);
  /** "Preparing the video… 40 %" while a video is made smaller before sending. */
  const [preparing, setPreparing] = createSignal("");
  const [dragging, setDragging] = createSignal(false);
  const [transfers, setTransfers] = createSignal<Record<string, TransferEvent>>({});

  let nextStageId = 1;
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  let list: HTMLOListElement | undefined;
  let box: HTMLTextAreaElement | undefined;

  const pinnedIds = createMemo(() => new Set((pinned() ?? []).map((m) => m.id)));
  const activePin = createMemo(() => {
    const listPins = pinned() ?? [];
    if (listPins.length === 0) return null;
    const idx = Math.min(pinIndex(), listPins.length - 1);
    return { message: listPins[idx], index: idx, total: listPins.length };
  });

  // New events: reload this chat and its pins.
  createEffect(
    on(
      () => props.tick,
      () => {
        refetch();
        refetchPinned();
      },
      { defer: true },
    ),
  );
  // Keep the newest message in view.
  createEffect(on(messages, () => requestAnimationFrame(toBottom)));
  createEffect(
    on(root, () => {
      setText("");
      setReplyTo(null);
      setEditing(null);
      setError("");
      setForwarding(null);
      setRecording(false);
      setFlashId(null);
      setPinIndex(0);
      clearStaged();
    }),
  );

  // Live file transfer progress and cancellation events.
  onMount(() => {
    let stopTransfer: (() => void) | undefined;
    void api
      .onTransfer((ev) => {
        setTransfers((prev) => {
          const next = { ...prev };
          if (ev.state === "done") {
            delete next[ev.sha256_hex];
          } else {
            next[ev.sha256_hex] = ev;
          }
          return next;
        });
      })
      .then((u) => {
        stopTransfer = u;
      });

    // OS-level drag and drop onto the chat window.
    let stopDrop: (() => void) | undefined;
    void getCurrentWebview()
      // eslint-disable-next-line solid/reactivity
      .onDragDropEvent((ev) => {
        if (props.contact.state !== "approved" || group()?.left) return;
        const p = ev.payload;
        if (p.type === "enter" || p.type === "over") {
          setDragging(true);
        } else if (p.type === "leave") {
          setDragging(false);
        } else if (p.type === "drop") {
          setDragging(false);
          if (p.paths.length > 0) void stagePaths(p.paths);
        }
      })
      .then((u) => {
        stopDrop = u;
      })
      .catch(() => {});

    onCleanup(() => {
      stopTransfer?.();
      stopDrop?.();
      if (flashTimer) clearTimeout(flashTimer);
      clearStaged();
    });
  });

  // Read marks (PROTOCOL §4.5): only while this chat is on screen and the window is in front.
  const markRead = () => {
    if (props.contact.state !== "approved" || document.visibilityState !== "visible" || !document.hasFocus()) return;
    if (!messages()?.some((m) => !m.outgoing)) return;
    api.markRead(root()).then(
      () => props.changed(),
      () => {},
    );
  };
  createEffect(on(messages, () => markRead(), { defer: true }));
  onMount(() => {
    window.addEventListener("focus", markRead);
    document.addEventListener("visibilitychange", markRead);
    onCleanup(() => {
      window.removeEventListener("focus", markRead);
      document.removeEventListener("visibilitychange", markRead);
    });
  });

  function toBottom() {
    if (list) list.scrollTop = list.scrollHeight;
  }

  // Smoothly scroll to a quoted or pinned message and briefly highlight it.
  const jumpTo = (targetId: number) => {
    const all = messages() ?? [];
    const found = all.find((m) => m.id === targetId);
    const rowId = found?.album_id ? found.album_id : targetId;
    const el = list?.querySelector<HTMLElement>(`#msg-${rowId}`);
    if (!el) {
      setError("That message is older than the messages currently shown.");
      return;
    }
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlashId(rowId);
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => setFlashId(null), 1600);
  };

  // Reading the newest messages: pictures that open keep the bottom in view. Reading older
  // ones: a picture that opens above them doesn't move what is being read.
  let atBottom = true;
  const onScroll = () => {
    if (list) atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
  };
  const pictureLoaded: Loaded = (el, before) => {
    if (!list) return;
    if (atBottom) return toBottom();
    const grew = el.offsetHeight - before;
    if (grew !== 0 && el.getBoundingClientRect().bottom <= list.getBoundingClientRect().top + 1) list.scrollTop += grew;
  };

  const run = async (f: () => Promise<unknown>) => {
    setError("");
    try {
      await f();
      refetch();
      refetchPinned();
      props.changed();
    } catch (e) {
      setError(errorText(e));
    }
  };

  function clearStaged() {
    for (const item of staged()) {
      if (item.kind === "blob" && item.thumb_url?.startsWith("blob:")) {
        URL.revokeObjectURL(item.thumb_url);
      }
    }
    setStaged([]);
  }

  function removeStaged(id: number) {
    setStaged((prev) => {
      const target = prev.find((x) => x.id === id);
      if (target?.kind === "blob" && target.thumb_url?.startsWith("blob:")) {
        URL.revokeObjectURL(target.thumb_url);
      }
      return prev.filter((x) => x.id !== id);
    });
  }

  /** The attachments whose "Send the original file" is ticked. Kept apart from the list, so that
   *  ticking one doesn't draw its row again and drop the keyboard's place. */
  const [originals, setOriginals] = createSignal<Readonly<Record<number, boolean>>>({});
  const isOriginal = (id: number) => originals()[id] === true;
  const setOriginal = (id: number, ticked: boolean) => setOriginals((prev) => ({ ...prev, [id]: ticked }));

  const stagePaths = async (paths: string[]) => {
    setError("");
    const room = MAX_STAGED - staged().length;
    if (room <= 0) {
      setError(`You can attach at most ${MAX_STAGED} files at once.`);
      return;
    }
    const chosen = paths.slice(0, room);
    if (paths.length > room) {
      setError(`Only the first ${MAX_STAGED} files were attached.`);
    }
    const added: StagedItem[] = [];
    for (const p of chosen) {
      try {
        const info = await api.fileInfoPreview(p);
        added.push({
          id: nextStageId++,
          kind: "path",
          path: info.path,
          name: info.name,
          size: info.size,
          mime_type: info.mime_type,
          thumb_url: info.thumb_url,
          photo: info.photo,
          video: info.video === true,
        });
      } catch (e) {
        setError(errorText(e));
      }
    }
    if (added.length > 0) {
      setStaged((prev) => [...prev, ...added]);
      box?.focus();
    }
  };

  const stageBlobs = async (files: File[]) => {
    setError("");
    const room = MAX_STAGED - staged().length;
    if (room <= 0) {
      setError(`You can attach at most ${MAX_STAGED} files at once.`);
      return;
    }
    const added: StagedItem[] = [];
    for (const f of files.slice(0, room)) {
      if (f.size > 64 * 1024 * 1024) {
        setError("That file is bigger than 64 MB, the most Veasna Lite can send.");
        continue;
      }
      try {
        const dataB64 = await fileToBase64(f);
        const ext = f.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
        const name = f.name && f.name !== "image.png" ? f.name : `screenshot-${Date.now()}.${ext}`;
        const thumb_url = f.type.startsWith("image/") ? URL.createObjectURL(f) : null;
        added.push({
          id: nextStageId++,
          kind: "blob",
          name,
          size: f.size,
          mime_type: f.type || "application/octet-stream",
          dataB64,
          thumb_url,
          photo: isPhoto(f.type, f.size),
        });
      } catch (e) {
        setError(errorText(e));
      }
    }
    if (added.length > 0) {
      setStaged((prev) => [...prev, ...added]);
      box?.focus();
    }
  };

  const onPaste = (e: ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].kind === "file") {
        const f = items[i].getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void stageBlobs(files);
    }
  };

  const send = (e?: Event) => {
    e?.preventDefault();
    if (sending()) return;
    const t = text();
    const items = staged();
    const ticked = originals();
    const ed = editing();
    if (!t.trim() && items.length === 0) return;

    const r = root();
    const reply = replyTo()?.id ?? null;

    if (items.length > 0 && !ed) {
      setSending(true);
      void run(async () => {
        try {
          const caption = t.trim() || null;
          const asFile = (x: StagedItem) => sendMode({ photo: x.photo, as_file: ticked[x.id] === true }) === "file";
          const attachments = items.map(
            (x): Attachment =>
              x.kind === "path"
                ? {
                    id: x.id,
                    kind: "path",
                    path: x.path,
                    name: x.name,
                    video: x.video,
                    asFile: x.video ? ticked[x.id] === true : asFile(x),
                  }
                : { id: x.id, kind: "blob", name: x.name, mimeType: x.mime_type, dataB64: x.dataB64, asFile: asFile(x) },
          );
          const note = await sendStaged(r, attachments, caption, reply, { status: setPreparing });
          if (note) setError(note);
          for (const item of items) {
            if (item.kind === "blob" && item.thumb_url?.startsWith("blob:")) {
              URL.revokeObjectURL(item.thumb_url);
            }
          }
          setStaged([]);
          setText("");
          setReplyTo(null);
        } finally {
          setSending(false);
        }
      });
      return;
    }

    if (!t.trim()) return;
    void run(async () => {
      if (ed) await api.editText(r, ed.env_id, t);
      else await api.sendText(r, t, reply);
      setText("");
      setReplyTo(null);
      setEditing(null);
    });
  };

  const sendSticker = (s: Sticker) => {
    const r = root();
    const reply = replyTo()?.id ?? null;
    const typed = singleEmoji(text()) === s.emoji;
    setStickersOpen(false);
    void run(async () => {
      await api.sendSticker(r, s, reply);
      setReplyTo(null);
      if (typed) setText("");
    });
  };

  const attach = async () => {
    const picked = await open({ multiple: true, directory: false, title: "Send files or photos" });
    if (typeof picked === "string") {
      await stagePaths([picked]);
    } else if (Array.isArray(picked) && picked.length > 0) {
      await stagePaths(picked);
    }
  };

  /** The file saved last, so that it can be opened from here. */
  const [saved, setSaved] = createSignal<{ name: string; path: string } | null>(null);
  const saveAs = async (m: Message) => {
    const path = await save({ defaultPath: m.file?.file_name, title: "Save the file" });
    if (!path) return;
    setSaved(null);
    setError("");
    try {
      await api.saveFile(m.id, path);
      setSaved({ name: m.file?.file_name ?? "the file", path });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const togglePin = (m: Message) => {
    const r = root();
    const isPinned = pinnedIds().has(m.id);
    setActionsFor(null);
    void run(() => (isPinned ? api.unpinMessage(r, m.id) : api.pinMessage(r, m.id)));
  };

  const cancelTransfer = (sha: string) => {
    void api.cancelTransfer(sha);
  };

  const retryTransfer = (sha: string) => {
    setTransfers((prev) => {
      const next = { ...prev };
      delete next[sha];
      return next;
    });
    void api.resumeTransfer(sha);
  };

  const byId = (id: number | null) => (id == null ? undefined : messages()?.find((m) => m.id === id));

  return (
    <div class="chat-shell" classList={{ "is-dragging": dragging() }}>
      <header>
        <div class="row">
          <button class="icon" aria-label="Back to chats" onClick={() => props.back()}>
            ←
          </button>
          <button class="who" onClick={() => props.openProfile()} title={group() ? "Group name and people" : "View profile"}>
            <Avatar root={root()} sha={props.contact.avatar} name={props.contact.name} group={Boolean(group())} tick={props.tick} />
            <span class="who-text">
              <h2>
                <span class="who-name-text">{props.contact.name || "Unnamed"}</span>
                <Show when={!group()}>
                  <Badges bits={props.contact.badges} />
                </Show>
              </h2>
              <Show when={group()}>{(g) => <span class="muted who-sub">{memberLine(g())}</span>}</Show>
              <Show when={!group() && statusLine(status())}>
                <span class={status()?.state === "online" ? "who-sub online" : "muted who-sub"}>{statusLine(status())}</span>
              </Show>
              <span class="visually-hidden">{group() ? "Group name and people" : "View profile"}</span>
            </span>
          </button>
        </div>
        <div class="row">
          <Show when={props.contact.state === "approved" && !props.contact.group?.left}>
            <MuteButton root={root()} until={props.contact.muted_until_ms} changed={() => props.changed()} />
          </Show>
          <button onClick={() => props.openProfile()}>{group() ? "Group" : "Profile"}</button>
        </div>
      </header>

      <Show when={props.contact.state === "approved" && activePin()}>
        {(ap) => (
          <div class="pin-bar" role="region" aria-label="Pinned message">
            <button
              type="button"
              class="pin-jump"
              onClick={() => jumpTo(ap().message.id)}
              title="Jump to pinned message"
            >
              <span class="pin-label">
                📌 Pinned{ap().total > 1 ? ` (${ap().index + 1}/${ap().total})` : ""}
              </span>
              <span class="pin-snippet">{snippetOf(ap().message)}</span>
            </button>
            <div class="pin-controls">
              <Show when={ap().total > 1}>
                <button
                  type="button"
                  class="icon pin-btn"
                  aria-label="Next pinned message"
                  title="Next pinned message"
                  onClick={() => setPinIndex((i) => (i + 1) % ap().total)}
                >
                  ↓
                </button>
              </Show>
              <button
                type="button"
                class="icon pin-btn"
                aria-label="Unpin this message"
                title="Unpin"
                onClick={() => void run(() => api.unpinMessage(root(), ap().message.id))}
              >
                ×
              </button>
            </div>
          </div>
        )}
      </Show>

      <Show when={props.contact.state === "requested_in"}>
        <div class="empty">
          <p>
            <strong>{props.contact.name || "Someone"}</strong> wants to chat with you.
          </p>
          <Show when={props.contact.note}>
            <p class="msg">{props.contact.note}</p>
          </Show>
          <p class="muted">Only accept people you know.</p>
          <div class="row" style={{ "justify-content": "center" }}>
            <button class="primary" onClick={() => run(() => api.acceptContact(root()))}>
              Accept
            </button>
            <button class="danger" onClick={() => run(() => api.blockContact(root()))}>
              Block
            </button>
          </div>
        </div>
      </Show>
      <Show when={props.contact.state === "requested_out"}>
        <div class="empty">
          <p>Your request is on its way. You can write once {props.contact.name || "they"} accept.</p>
          <p class="muted">They get it when their app is open, on this network or through a relay.</p>
        </div>
      </Show>
      <Show when={props.contact.state === "blocked"}>
        <div class="empty">
          <p>You blocked this person. Nothing from them reaches you.</p>
        </div>
      </Show>

      <Show when={props.contact.state === "approved"}>
        <ol
          class="messages"
          style={{ background: chatSurface(wall()) }}
          ref={list}
          onScroll={onScroll}
          aria-label={group() ? `Messages in ${props.contact.name}` : `Messages with ${props.contact.name}`}
          aria-live="polite"
        >
          <Show when={messages()?.length === 0}>
            <li class="empty muted">No messages yet. Say hello.</li>
          </Show>
          <For each={shownRows()}>
            {(m, i) => (
              <li
                id={`msg-${m.id}`}
                class="msg"
                classList={{ out: m.outgoing, flash: flashId() === m.id, "is-sticker": !!m.sticker && !m.deleted, "group-in": !!group() && !m.outgoing }}
                style={group() && !m.outgoing ? { "--name-hue": nameHue(m.sender_hex) } : undefined}
              >
                <Show when={group() && !m.outgoing && places()[i()]?.last}>
                  <button type="button" class="sender-pic" aria-label={`${from(m)}: view profile`} title={`${from(m)}: view profile`}
                    onClick={() => props.openPerson?.(m.sender_hex)}>
                    <Avatar root={m.sender_hex} sha={pictureOf(m.sender_hex)} name={from(m)} tick={props.tick} />
                  </button>
                </Show>
                <Show when={group() && !m.outgoing} fallback={<span class="visually-hidden">{from(m)}:</span>}>
                  <Show when={places()[i()]?.first} fallback={<span class="visually-hidden">{from(m)}:</span>}>
                    <div class="sender">
                      <button type="button" class="sender-name" title="View profile" onClick={() => props.openPerson?.(m.sender_hex)}>
                        {from(m)}
                      </button>
                      <Show when={roleOf(group()!, m.sender_hex)}>{(r) => <span class="role-tag">{r()}</span>}</Show>
                    </div>
                  </Show>
                </Show>
                <Show when={byId(m.reply_to_id)}>
                  {(q) => (
                    <button
                      type="button"
                      class="quote"
                      aria-label={`Jump to quoted message: ${snippetOf(q())}`}
                      onClick={() => jumpTo(q().id)}
                    >
                      {snippetOf(q())}
                    </button>
                  )}
                </Show>
                <Show
                  when={m.deleted}
                  fallback={
                    <Show
                      when={m.album_id ? albumOf(messages() ?? [], m) : null}
                      fallback={
                        <Body
                          m={m}
                          root={root()}
                          save={saveAs}
                          loaded={pictureLoaded}
                          transfers={transfers()}
                          onCancelTransfer={cancelTransfer}
                          onRetryTransfer={retryTransfer}
                          openPack={(st) => setPackSheet({ src: st.src, pack: st.pack, relays: st.relays })}
                          changed={() => {
                            refetch();
                            props.changed();
                          }}
                        />
                      }
                    >
                      {(items) => (
                        <Album
                          items={items()}
                          save={saveAs}
                          loaded={pictureLoaded}
                          transfers={transfers()}
                          onCancelTransfer={cancelTransfer}
                          onRetryTransfer={retryTransfer}
                        />
                      )}
                    </Show>
                  }
                >
                  <em class="muted">Message deleted</em>
                </Show>
                <Show when={m.reactions.length > 0}>
                  <div class="reactions" aria-label="Reactions">
                    <For each={m.reactions}>{([emoji]) => <span>{emoji}</span>}</For>
                  </div>
                </Show>
                <div class="meta">
                  <Show when={pinnedIds().has(m.id)}>
                    <span title="Pinned" aria-label="Pinned">
                      📌
                    </span>
                  </Show>
                  <Show when={m.edited && !m.deleted}>
                    <span>edited</span>
                  </Show>
                  <time datetime={new Date(m.hlc_ms).toISOString()}>{messageTime(m.hlc_ms)}</time>
                  <Show when={m.outgoing}>
                    <StatusIcon state={tickOf(albumOf(messages() ?? [], m).at(-1) ?? m)} />
                  </Show>
                  <Show when={!m.deleted}>
                    <button
                      class="more"
                      aria-label="More actions for this message"
                      aria-expanded={actionsFor() === m.id}
                      onClick={() => setActionsFor(actionsFor() === m.id ? null : m.id)}
                    >
                      ⋯
                    </button>
                  </Show>
                </div>
                <Show when={!m.deleted && actionsFor() === m.id}>
                  <div class="actions" role="group" aria-label="Message actions">
                    <button
                      onClick={() => {
                        setEditing(null);
                        setReplyTo(m);
                        setActionsFor(null);
                        box?.focus();
                      }}
                    >
                      Reply
                    </button>
                    <For each={REACTIONS}>
                      {(r) => (
                        <button
                          onClick={() => {
                            setActionsFor(null);
                            void run(() => api.react(root(), m.env_id, r));
                          }}
                          aria-label={`React with ${r}`}
                        >
                          {r}
                        </button>
                      )}
                    </For>
                    <button onClick={() => togglePin(m)}>{pinnedIds().has(m.id) ? "Unpin" : "Pin"}</button>
                    <button
                      onClick={() => {
                        setActionsFor(null);
                        setForwarding(m);
                      }}
                    >
                      Forward
                    </button>
                    <Show when={m.outgoing && !m.file}>
                      <button
                        onClick={() => {
                          setReplyTo(null);
                          setEditing(m);
                          setText(m.text);
                          setActionsFor(null);
                          box?.focus();
                        }}
                      >
                        Edit
                      </button>
                    </Show>
                    <Show when={m.outgoing}>
                      <button
                        class="danger"
                        onClick={() => {
                          setActionsFor(null);
                          const all = albumOf(messages() ?? [], m);
                          void run(async () => {
                            for (const x of all) await api.deleteMessage(root(), x.env_id);
                          });
                        }}
                      >
                        {m.album_id ? "Delete album" : "Delete"}
                      </button>
                    </Show>
                  </div>
                </Show>
              </li>
            )}
          </For>
        </ol>

        <Show when={dragging()}>
          <div class="drop-overlay" aria-live="polite">
            <div class="drop-overlay-box">Drop files or photos here to attach</div>
          </div>
        </Show>

        <Show when={playing()}>{(m) => <Player m={m()} close={() => setPlaying(null)} />}</Show>
        <Show when={forwarding()}>
          {(m) => (
            <Forward
              message={m()}
              contacts={props.contacts}
              close={(sent) => {
                setForwarding(null);
                if (sent) props.changed();
              }}
            />
          )}
        </Show>
        <Show when={replyTo() || editing()}>
          <div class="replying">
            <span>
              {editing() ? "Editing your message" : `Replying to: ${replyTo() ? snippetOf(replyTo()!) : ""}`}
            </span>
            <button
              onClick={() => {
                setReplyTo(null);
                setEditing(null);
                setText("");
              }}
            >
              Cancel
            </button>
          </div>
        </Show>

        <Show when={staged().length > 0}>
          <div class="staged-tray" role="region" aria-label="Attached files ready to send">
            <div class="staged-list">
              <For each={staged()}>
                {(item) => (
                  <div class="staged-item">
                    <Show
                      when={item.thumb_url}
                      fallback={
                        <div class="staged-icon" aria-hidden="true">
                          📎
                        </div>
                      }
                    >
                      {(src) => <img class="staged-thumb" src={src()} alt={item.name} />}
                    </Show>
                    <div class="staged-meta">
                      <span class="staged-name" title={item.name}>
                        {item.name}
                      </span>
                      <span class="muted staged-size">{humanSize(item.size)}</span>
                    </div>
                    <Show when={item.photo || (item.kind === "path" && item.video)}>
                      <label class="staged-as">
                        <input
                          type="checkbox"
                          checked={isOriginal(item.id)}
                          onChange={(e) => setOriginal(item.id, e.currentTarget.checked)}
                        />
                        Send the original file
                      </label>
                    </Show>
                    <button
                      type="button"
                      class="staged-remove"
                      aria-label={`Remove ${item.name}`}
                      onClick={() => removeStaged(item.id)}
                    >
                      ×
                    </button>
                  </div>
                )}
              </For>
            </div>
            <div class="staged-head">
              <span class="muted">
                {staged().length === 1 ? "1 attachment" : `${staged().length} attachments`}
              </span>
              <Show when={preparing()}>
                <span class="muted" role="status">
                  {preparing()}
                </span>
              </Show>
              <button type="button" class="link" onClick={clearStaged}>
                Clear all
              </button>
            </div>
          </div>
        </Show>

        <Show when={error()}>
          <p class="error status-line" role="alert">
            {error()}
          </p>
        </Show>
        <Show when={saved()}>
          {(s) => (
            <p class="muted status-line saved-line" role="status">
              Saved {s().name}.
              <button
                type="button"
                class="link"
                aria-label={`Open ${s().name}`}
                onClick={() => void run(() => api.openPath(s().path))}
              >
                Open
              </button>
            </p>
          )}
        </Show>
        <Show when={recording()}>
          <Recorder
            send={(r) => {
              const to = root();
              setRecording(false);
              void run(() => api.sendVoice(to, r.audioB64, r.mimeType, r.durationMs, r.levels));
            }}
            cancel={() => {
              setRecording(false);
              box?.focus();
            }}
            failed={(why) => {
              setRecording(false);
              setError(why);
            }}
          />
        </Show>
        <Show when={group()?.left}>
          <p class="muted status-line">You left this group, so you can't write here.</p>
        </Show>
        <Show when={!recording() && !group()?.left}>
          <div class="composer-wrap">
            <Show when={stickersOpen()}>
              <StickerPicker
                onPick={sendSticker}
                onOpenPack={(src, pack, relays) => setPackSheet({ src, pack, relays })}
                onClose={() => setStickersOpen(false)}
              />
            </Show>
            <Show when={emojiStickers().length > 0 && !stickersOpen()}>
              <ul class="sticker-suggest" aria-label="Stickers for this emoji">
                <For each={emojiStickers()}>
                  {(s) => (
                    <li>
                      <button
                        type="button"
                        class="sticker-pick"
                        aria-label={`Send sticker ${s.emoji}`}
                        onClick={() => {
                          noteRecent(s);
                          sendSticker(s);
                        }}
                      >
                        <StickerImage sticker={s} size="cell" />
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </div>
          <form class="composer" onSubmit={send}>
            <button
              type="button"
              class="icon"
              aria-label="Send files or photos"
              title="Send files or photos (or drag & drop, or paste a screenshot)"
              onClick={() => void attach()}
            >
              📎
            </button>
            <button
              type="button"
              class="icon sticker-toggle"
              aria-label="Stickers"
              title="Stickers"
              aria-expanded={stickersOpen()}
              disabled={!!editing()}
              onClick={() => setStickersOpen(!stickersOpen())}
            >
              🙂
            </button>
            <label for="composer" class="visually-hidden">
              Message
            </label>
            <textarea
              id="composer"
              ref={box}
              rows={1}
              placeholder={staged().length > 0 ? "Add a caption (optional)…" : "Write a message"}
              value={text()}
              onInput={(e) => setText(e.currentTarget.value)}
              onPaste={onPaste}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.isComposing) send(e);
                if (e.key === "Escape") {
                  setReplyTo(null);
                  setEditing(null);
                }
              }}
            />
            <Show
              when={text().trim() || editing() || staged().length > 0}
              fallback={
                <button
                  type="button"
                  class="icon"
                  aria-label="Record a voice message"
                  title="Record a voice message"
                  onClick={() => {
                    setError("");
                    setReplyTo(null);
                    setRecording(true);
                  }}
                >
                  🎤
                </button>
              }
            >
              <button
                type="submit"
                class="primary"
                disabled={sending() || (!text().trim() && staged().length === 0)}
              >
                {sending() ? "Sending…" : editing() ? "Save" : "Send"}
              </button>
            </Show>
          </form>
        </Show>
        <Show when={packSheet()}>
          {(ps) => (
            <PackSheet
              src={ps().src}
              pack={ps().pack}
              relays={ps().relays}
              onSend={sendSticker}
              onClose={() => setPackSheet(null)}
            />
          )}
        </Show>
      </Show>
    </div>
  );
}

function TransferStatus(props: {
  sha: string;
  file: FileInfo;
  transfer: TransferEvent | undefined;
  onCancel: (sha: string) => void;
  onRetry: (sha: string) => void;
}) {
  const pct = () => {
    const t = props.transfer;
    if (!t || t.total <= 0) return 0;
    return Math.min(100, Math.round((t.done / t.total) * 100));
  };

  return (
    <Show when={props.transfer || !props.file.available}>
      <div class="transfer-box">
        <Show
          when={props.transfer?.state === "active"}
          fallback={
            <Show
              when={props.transfer?.state === "cancelled"}
              fallback={
                <Show
                  when={props.transfer?.state === "failed"}
                  fallback={
                    <Show when={!props.file.available}>
                      <div class="row transfer-row">
                        <span class="muted">{onItsWay(props.file)}</span>
                        <Show when={props.sha}>
                          <button type="button" class="transfer-btn" onClick={() => props.onCancel(props.sha)}>
                            Cancel
                          </button>
                        </Show>
                      </div>
                    </Show>
                  }
                >
                  <div class="row transfer-row">
                    <span class="muted">Transfer interrupted.</span>
                    <button type="button" class="transfer-btn" onClick={() => props.onRetry(props.sha)}>
                      Retry
                    </button>
                  </div>
                </Show>
              }
            >
              <div class="row transfer-row">
                <span class="muted">Transfer cancelled.</span>
                <button type="button" class="transfer-btn" onClick={() => props.onRetry(props.sha)}>
                  Retry
                </button>
              </div>
            </Show>
          }
        >
          <div class="transfer-progress-wrap">
            <progress class="transfer-progress" value={props.transfer?.done ?? 0} max={Math.max(1, props.transfer?.total ?? 1)} />
            <div class="row transfer-row">
              <span class="muted transfer-stats">
                {props.transfer?.direction === "send" ? "Sending" : "Receiving"} {pct()}%
                {props.transfer && props.transfer.total > 0
                  ? ` · ${humanSize(props.transfer.done)} / ${humanSize(props.transfer.total)}`
                  : ""}
                {props.transfer && humanSpeed(props.transfer.bytes_per_sec)
                  ? ` · ${humanSpeed(props.transfer.bytes_per_sec)}`
                  : ""}
              </span>
              <button type="button" class="transfer-btn" onClick={() => props.onCancel(props.sha)}>
                Cancel
              </button>
            </div>
          </div>
        </Show>
      </div>
    </Show>
  );
}

function Body(props: {
  m: Message;
  root: string;
  save: (m: Message) => void;
  loaded: Loaded;
  transfers: Record<string, TransferEvent>;
  onCancelTransfer: (sha: string) => void;
  onRetryTransfer: (sha: string) => void;
  openPack: (s: Sticker) => void;
  changed: () => void;
}) {
  return (
    <Show when={props.m.sticker} fallback={<MessageBody {...props} />}>
      {(st) => <StickerBubble sticker={st()} onOpenPack={(s) => props.openPack(s)} />}
    </Show>
  );
}

function MessageBody(props: {
  m: Message;
  root: string;
  save: (m: Message) => void;
  loaded: Loaded;
  transfers: Record<string, TransferEvent>;
  onCancelTransfer: (sha: string) => void;
  onRetryTransfer: (sha: string) => void;
  changed: () => void;
}) {
  return (
    <Show
      when={props.m.voice}
      fallback={
        <FileBody
          m={props.m}
          save={props.save}
          loaded={props.loaded}
          transfers={props.transfers}
          onCancelTransfer={props.onCancelTransfer}
          onRetryTransfer={props.onRetryTransfer}
        />
      }
    >
      {(v) => (
        <VoicePlayer
          duration={v().duration_ms}
          waveform={v().waveform}
          available={!!props.m.file?.available}
          outgoing={props.m.outgoing}
          listened={props.m.listened}
          load={() => api.audio(props.m.id)}
          played={() => {
            api.markPlayed(props.root, props.m.id).then(props.changed, () => {});
          }}
        />
      )}
    </Show>
  );
}

/** Photos and videos sent together, as one grid with the caption under it; each tile saves its file. */
function Album(props: {
  items: Message[];
  save: (m: Message) => void;
  loaded: Loaded;
  transfers: Record<string, TransferEvent>;
  onCancelTransfer: (sha: string) => void;
  onRetryTransfer: (sha: string) => void;
}) {
  const activeTransfer = () => {
    for (const m of props.items) {
      const sha = m.file?.sha256_hex;
      if (sha && props.transfers[sha]) return { sha, file: m.file!, ev: props.transfers[sha] };
    }
    return null;
  };
  return (
    <>
      <ul
        class="album"
        aria-label={albumLabel(props.items)}
        style={{ "grid-template-columns": `repeat(${columns(props.items.length)}, 1fr)` }}
      >
        <For each={props.items}>
          {(m) => {
            const video = () => !!m.file?.mime_type.startsWith("video/");
            let tile: HTMLButtonElement | undefined;
            const [pic, shown] = lazyPicture(
              () => (m.file?.available && !video() ? m.id : false),
              () => tile,
              160,
              props.loaded,
            );
            const name = () => m.file?.file_name ?? "";
            return (
              <li>
                <button
                  ref={tile}
                  class="tile"
                  disabled={!m.file?.available && !video()}
                  aria-label={
                    video() ? `Video ${name()}, play` : `Photo ${name()}${m.file?.available ? ", save" : ", on its way"}`
                  }
                  title={name()}
                  onClick={() => (video() ? setPlaying(m) : props.save(m))}
                >
                  <Show when={pic() || thumbUrl(m.file?.preview)} fallback={<span aria-hidden="true">{video() ? "▶" : "🖼"}</span>}>
                    <Show when={thumbUrl(m.file?.preview)}>
                      {(t) => <img class="media-thumb" src={t()} alt="" aria-hidden="true" />}
                    </Show>
                    <Show when={pic()}>{(src) => <img src={src()} alt="" decoding="async" onLoad={shown} />}</Show>
                    <Show when={video()}>
                      <span class="media-play" aria-hidden="true">
                        ▶
                      </span>
                    </Show>
                  </Show>
                </button>
              </li>
            );
          }}
        </For>
      </ul>
      <Show when={activeTransfer()}>
        {(at) => (
          <TransferStatus
            sha={at().sha}
            file={at().file}
            transfer={at().ev}
            onCancel={props.onCancelTransfer}
            onRetry={props.onRetryTransfer}
          />
        )}
      </Show>
      <Show when={props.items[0]?.text}>
        {(t) => (
          <div class="caption">
            <RichText text={t()} />
          </div>
        )}
      </Show>
    </>
  );
}

function FileBody(props: {
  m: Message;
  save: (m: Message) => void;
  loaded: Loaded;
  transfers: Record<string, TransferEvent>;
  onCancelTransfer: (sha: string) => void;
  onRetryTransfer: (sha: string) => void;
}) {
  const f = () => props.m.file;
  const [openProblem, setOpenProblem] = createSignal("");
  const transfer = () => {
    const sha = f()?.sha256_hex;
    return sha ? props.transfers[sha] : undefined;
  };
  let part: HTMLDivElement | undefined;
  // lazyPicture reads `id` inside its own effect, and `loaded` only when a picture has opened.
  // eslint-disable-next-line solid/reactivity
  const [pic, shown] = lazyPicture(() => (f()?.available && f()?.mime_type.startsWith("image/") ? props.m.id : false), () => part, 320, (el, before) => props.loaded(el, before));
  return (
    <Show when={f()} fallback={<RichText text={props.m.text} />}>
      {(file) => (
        <div ref={part}>
          <MediaFrame file={file()} src={pic()} alt={`Picture: ${file().file_name}`} max={320} onLoad={shown} />
          <div class="row">
            <span>📎 {file().file_name}</span>
            <span class="muted">{humanSize(file().size)}</span>
          </div>
          <TransferStatus
            sha={file().sha256_hex}
            file={file()}
            transfer={transfer()}
            onCancel={props.onCancelTransfer}
            onRetry={props.onRetryTransfer}
          />
          <div class="row file-actions">
            <Show when={playable(file())}>
              <button type="button" onClick={() => setPlaying(props.m)}>
                Play
              </button>
            </Show>
            <Show when={file().available}>
              <button type="button" onClick={() => void openFile(props.m, setOpenProblem)}>
                Open
              </button>
              <button type="button" onClick={() => props.save(props.m)}>
                Save…
              </button>
            </Show>
          </div>
          <Show when={openProblem()}>
            <p class="error" role="alert">
              {openProblem()}
            </p>
          </Show>
          <Show when={directNote(props.m)}>
            {(note) => (
              <p class="file-note">
                <span aria-hidden="true">⚠ </span>
                {note()}
              </p>
            )}
          </Show>
          {/* The caption sent with a photo or file (Nokor IM sends one in `text`). */}
          <Show when={props.m.text.trim()}>
            <div class="caption" style={{ "margin-top": "0.5rem" }}>
              <RichText text={props.m.text} />
            </div>
          </Show>
        </div>
      )}
    </Show>
  );
}

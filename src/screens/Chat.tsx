// One chat: its messages, and the composer. A pending request shows accept / block instead.
import { createEffect, createResource, createSignal, For, on, Show } from "solid-js";
import { open, save } from "@tauri-apps/plugin-dialog";
import { api, errorText, type Contact, type Message } from "../api";
import { grouped, humanSize, messageTime } from "../lib/format";

const REACTIONS = ["👍", "❤️", "😂", "😮", "🙏"];

export function Chat(props: { contact: Contact; tick: number; back: () => void; changed: () => void }) {
  const root = () => props.contact.root_hex;
  const [messages, { refetch }] = createResource(root, (r) => api.messages(r));
  const [text, setText] = createSignal("");
  const [replyTo, setReplyTo] = createSignal<Message | null>(null);
  const [editing, setEditing] = createSignal<Message | null>(null);
  const [error, setError] = createSignal("");
  const [showSafety, setShowSafety] = createSignal(false);
  // The message whose actions (reply, react, edit, delete) are open.
  const [actionsFor, setActionsFor] = createSignal<number | null>(null);
  let list: HTMLOListElement | undefined;
  let box: HTMLTextAreaElement | undefined;

  // New events: reload this chat.
  createEffect(on(() => props.tick, () => refetch(), { defer: true }));
  // Keep the newest message in view.
  createEffect(
    on(messages, () => requestAnimationFrame(toBottom)),
  );
  createEffect(
    on(root, () => {
      setText("");
      setReplyTo(null);
      setEditing(null);
      setError("");
      setShowSafety(false);
    }),
  );

  function toBottom() {
    if (list) list.scrollTop = list.scrollHeight;
  }

  const run = async (f: () => Promise<unknown>) => {
    setError("");
    try {
      await f();
      refetch();
      props.changed();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const send = (e?: Event) => {
    e?.preventDefault();
    const t = text();
    if (!t.trim()) return;
    const ed = editing();
    const r = root();
    const reply = replyTo()?.id ?? null;
    void run(async () => {
      if (ed) await api.editText(r, ed.env_id, t);
      else await api.sendText(r, t, reply);
      setText("");
      setReplyTo(null);
      setEditing(null);
    });
  };

  const attach = async () => {
    const r = root();
    const path = await open({ multiple: false, directory: false, title: "Send a file" });
    if (typeof path === "string") void run(() => api.sendFile(r, path));
  };

  const saveAs = async (m: Message) => {
    const path = await save({ defaultPath: m.file?.file_name, title: "Save the file" });
    if (path) {
      await run(() => api.saveFile(m.id, path));
    }
  };

  const byId = (id: number | null) => (id == null ? undefined : messages()?.find((m) => m.id === id));

  return (
    <>
      <header>
        <div class="row">
          <button class="icon" aria-label="Back to chats" onClick={() => props.back()}>
            ←
          </button>
          <h2>{props.contact.name || "Unnamed"}</h2>
        </div>
        <button onClick={() => setShowSafety(!showSafety())} aria-expanded={showSafety()}>
          Safety number
        </button>
      </header>
      <Show when={showSafety()}>
        <div class="page" style={{ "padding-bottom": "0" }}>
          <p>
            To be sure you are writing to the right person, compare this number with the one they see for you, in person
            or on a call.
          </p>
          <p class="mono">{grouped(props.contact.safety_number)}</p>
        </div>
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
        <ol class="messages" ref={list} aria-label={`Messages with ${props.contact.name}`} aria-live="polite">
          <Show when={messages()?.length === 0}>
            <li class="empty muted">No messages yet. Say hello.</li>
          </Show>
          <For each={messages()}>
            {(m) => (
              <li class="msg" classList={{ out: m.outgoing }}>
                <span class="visually-hidden">{m.outgoing ? "You:" : `${props.contact.name}:`}</span>
                <Show when={byId(m.reply_to_id)}>
                  {(q) => <div class="quote">{q().deleted ? "Message deleted" : q().text || q().file?.file_name}</div>}
                </Show>
                <Show when={m.deleted} fallback={<Body m={m} save={saveAs} loaded={toBottom} />}>
                  <em class="muted">Message deleted</em>
                </Show>
                <Show when={m.reactions.length > 0}>
                  <div class="reactions" aria-label="Reactions">
                    <For each={m.reactions}>{([emoji]) => <span>{emoji}</span>}</For>
                  </div>
                </Show>
                <div class="meta">
                  <Show when={m.edited && !m.deleted}>
                    <span>edited</span>
                  </Show>
                  <time datetime={new Date(m.hlc_ms).toISOString()}>{messageTime(m.hlc_ms)}</time>
                  <Show when={m.outgoing}>
                    <span>{m.delivered ? "✓✓ Delivered" : "✓ Sent"}</span>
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
                    <button onClick={() => { setEditing(null); setReplyTo(m); setActionsFor(null); box?.focus(); }}>
                      Reply
                    </button>
                    <For each={REACTIONS}>
                      {(r) => (
                        <button onClick={() => { setActionsFor(null); void run(() => api.react(root(), m.env_id, r)); }} aria-label={`React with ${r}`}>
                          {r}
                        </button>
                      )}
                    </For>
                    <Show when={m.outgoing && !m.file}>
                      <button onClick={() => { setReplyTo(null); setEditing(m); setText(m.text); setActionsFor(null); box?.focus(); }}>Edit</button>
                    </Show>
                    <Show when={m.outgoing}>
                      <button class="danger" onClick={() => { setActionsFor(null); void run(() => api.deleteMessage(root(), m.env_id)); }}>
                        Delete
                      </button>
                    </Show>
                  </div>
                </Show>
              </li>
            )}
          </For>
        </ol>
        <Show when={replyTo() || editing()}>
          <div class="replying">
            <span>
              {editing() ? "Editing your message" : `Replying to: ${replyTo()?.text || replyTo()?.file?.file_name || ""}`}
            </span>
            <button onClick={() => { setReplyTo(null); setEditing(null); setText(""); }}>Cancel</button>
          </div>
        </Show>
        <Show when={error()}>
          <p class="error status-line" role="alert">
            {error()}
          </p>
        </Show>
        <form class="composer" onSubmit={send}>
          <button type="button" class="icon" aria-label="Send a file" title="Send a file" onClick={attach}>
            📎
          </button>
          <label for="composer" class="visually-hidden">
            Message
          </label>
          <textarea
            id="composer"
            ref={box}
            rows={1}
            placeholder="Write a message"
            value={text()}
            onInput={(e) => setText(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.isComposing) send(e);
              if (e.key === "Escape") { setReplyTo(null); setEditing(null); }
            }}
          />
          <button type="submit" class="primary" disabled={!text().trim()}>
            {editing() ? "Save" : "Send"}
          </button>
        </form>
      </Show>
    </>
  );
}

function Body(props: { m: Message; save: (m: Message) => void; loaded: () => void }) {
  const f = () => props.m.file;
  const [pic] = createResource(
    () => (f()?.available && f()?.mime_type.startsWith("image/") ? props.m.id : false),
    (id) => api.picture(id),
  );
  return (
    <Show when={f()} fallback={<div style={{ "white-space": "pre-wrap" }}>{props.m.text}</div>}>
      {(file) => (
        <div>
          <Show when={pic()}>{(src) => <img src={src()} alt={`Picture: ${file().file_name}`} onLoad={() => props.loaded()} />}</Show>
          <div class="row">
            <span>📎 {file().file_name}</span>
            <span class="muted">{humanSize(file().size)}</span>
          </div>
          <Show
            when={file().available}
            fallback={
              <p class="muted">{file().multi_part ? "This file is too big for Veasna Lite yet." : "The file is on its way…"}</p>
            }
          >
            <button onClick={() => props.save(props.m)}>Save…</button>
          </Show>
        </div>
      )}
    </Show>
  );
}

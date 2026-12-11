// The main window: contacts and chats on the left, the open chat (or a page) on the right.
import { createResource, createSignal, For, Match, onCleanup, onMount, Show, Switch } from "solid-js";
import { api, errorText, type Contact, type Status } from "../api";
import { initials, messageTime, preview } from "../lib/format";
import { ConnectionStatus } from "./ConnectionStatus";
import { Chat } from "./Chat";
import { AddContact } from "./AddContact";
import { SettingsPage } from "./Settings";

type View = { kind: "chat"; root: string } | { kind: "add" } | { kind: "settings" } | { kind: "none" };

export function Main(props: { status: Status; refreshStatus: () => void }) {
  const [contacts, { refetch }] = createResource(api.contacts);
  const [loopback, { refetch: refetchLoopback }] = createResource(api.loopbackState);
  const [hideLoopback, setHideLoopback] = createSignal(localStorage.getItem("hide-loopback") === "1");
  const [loopbackError, setLoopbackError] = createSignal("");
  const [view, setView] = createSignal<View>({ kind: "none" });
  const [tick, setTick] = createSignal(0);
  const [announce, setAnnounce] = createSignal("");

  onMount(async () => {
    const stop = await api.onEvent((e) => {
      refetch();
      refetchLoopback();
      setTick((t) => t + 1);
      const who = contacts()?.find((c) => c.root_hex === e.contact_hex)?.name ?? "Someone";
      if (e.kind === "request") setAnnounce(`${who} wants to chat with you.`);
      if (e.kind === "accepted") setAnnounce(`${who} accepted your request.`);
    });
    onCleanup(stop);
  });

  const addLoopback = async () => {
    setLoopbackError("");
    try {
      const root = await api.addLoopback();
      refetch();
      refetchLoopback();
      setView({ kind: "chat", root });
    } catch (err) {
      setLoopbackError(errorText(err));
    }
  };
  const dismissLoopback = () => {
    localStorage.setItem("hide-loopback", "1");
    setHideLoopback(true);
  };

  const byState = (s: Contact["state"]) => (contacts() ?? []).filter((c) => c.state === s);
  const sorted = () =>
    byState("approved").sort((a, b) => (b.last?.hlc_ms ?? 0) - (a.last?.hlc_ms ?? 0));
  const current = () => {
    const v = view();
    return v.kind === "chat" ? contacts()?.find((c) => c.root_hex === v.root) : undefined;
  };

  return (
    <div class="app" classList={{ "chat-open": view().kind !== "none" }}>
      <nav class="sidebar" aria-label="Chats and contacts">
        <header>
          <h1>Veasna Lite</h1>
          <div class="row">
            <button class="icon" aria-label="Add a contact" title="Add a contact" onClick={() => setView({ kind: "add" })}>
              ＋
            </button>
            <button class="icon" aria-label="Settings" title="Settings" onClick={() => setView({ kind: "settings" })}>
              ⚙
            </button>
          </div>
        </header>
        <Show when={!props.status.backed_up}>
          <div class="banner warning-banner" role="note">
            <p>You haven't backed up your 24 words.</p>
            <button class="link" onClick={() => setView({ kind: "settings" })}>
              Back up now
            </button>
          </div>
        </Show>
        <Show when={loopback() === "add" && !hideLoopback()}>
          <section class="banner try-card" aria-labelledby="try-title">
            <h2 id="try-title">Try it out with Jassica</h2>
            <p>Jassica is a test contact. She accepts your request and sends back every message, so you can check that everything works.</p>
            <Show when={loopbackError()}>
              <p class="error" role="alert">
                {loopbackError()}
              </p>
            </Show>
            <div class="row">
              <button class="primary" onClick={addLoopback}>
                Add Jassica
              </button>
              <button onClick={dismissLoopback}>Not now</button>
            </div>
          </section>
        </Show>
        <div class="list" role="presentation">
          <Group title="Wants to chat" items={byState("requested_in")} view={view()} open={(r) => setView({ kind: "chat", root: r })} sub={(c) => c.note || "New contact request"} />
          <Group title="Chats" items={sorted()} view={view()} open={(r) => setView({ kind: "chat", root: r })} sub={(c) => preview(c.last)} time />
          <Group title="Waiting for them to accept" items={byState("requested_out")} view={view()} open={(r) => setView({ kind: "chat", root: r })} sub={() => "Request sent"} />
          <Show when={contacts() && contacts()!.length === 0}>
            <div class="empty">
              <p>No contacts yet.</p>
              <p class="hint">Pair with a code, scan a QR code or swap links.</p>
              <button class="primary" onClick={() => setView({ kind: "add" })}>
                Add a contact
              </button>
            </div>
          </Show>
          <Show when={contacts.error}>
            <p class="error" role="alert">
              {errorText(contacts.error)}
            </p>
          </Show>
        </div>
        <ConnectionStatus tick={tick()} openSettings={() => setView({ kind: "settings" })} />
      </nav>
      <main class="pane">
        <Switch fallback={<div class="empty"><p class="muted">Pick a chat, or add a contact to start one.</p></div>}>
          <Match when={current()}>
            {(c) => (
              <Chat
                contact={c()}
                tick={tick()}
                back={() => setView({ kind: "none" })}
                changed={() => refetch()}
              />
            )}
          </Match>
          <Match when={view().kind === "add"}>
            <AddContact
              back={() => setView({ kind: "none" })}
              added={(root) => {
                refetch();
                setView({ kind: "chat", root });
              }}
            />
          </Match>
          <Match when={view().kind === "settings"}>
            <SettingsPage status={props.status} back={() => setView({ kind: "none" })} changed={props.refreshStatus} />
          </Match>
        </Switch>
      </main>
      <div class="visually-hidden" aria-live="polite">
        {announce()}
      </div>
    </div>
  );
}

function Group(props: {
  title: string;
  items: Contact[];
  view: View;
  open: (root: string) => void;
  sub: (c: Contact) => string;
  time?: boolean;
}) {
  return (
    <Show when={props.items.length > 0}>
      <h2 class="section-title">{props.title}</h2>
      <ul class="list" style={{ padding: 0 }}>
        <For each={props.items}>
          {(c) => (
            <li>
              <button
                aria-current={props.view.kind === "chat" && props.view.root === c.root_hex ? "true" : undefined}
                onClick={() => props.open(c.root_hex)}
              >
                <span class="avatar" aria-hidden="true">
                  {initials(c.name)}
                </span>
                <span class="text">
                  <span class="name">{c.name || "Unnamed"}</span>
                  <span class="sub">{props.sub(c)}</span>
                </span>
                <Show when={props.time && c.last}>
                  <span class="muted" style={{ "font-size": "0.8rem" }}>
                    {messageTime(c.last!.hlc_ms)}
                  </span>
                </Show>
              </button>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

// The main window: contacts and chats on the left, the open chat (or a page) on the right.
import { createEffect, createResource, createSignal, For, type JSX, Match, onCleanup, onMount, Show, Switch } from "solid-js";
import { Search } from "./Search";
import { api, errorText, type Contact, type GroupInvite, type Status } from "../api";
import { messageTime, preview } from "../lib/format";
import { Avatar } from "../ui/Avatar";
import { Badges } from "../ui/Badges";
import { GroupIcon } from "../ui/GroupIcon";
import { StatusIcon, tickOf } from "../ui/StatusIcon";
import { isMuted, mutedLabel } from "../lib/mute";
import { Profile } from "./Profile";
import { ConnectionStatus } from "./ConnectionStatus";
import { Chat } from "./Chat";
import { AddContact } from "./AddContact";
import { SettingsPage } from "./Settings";
import { GroupPage } from "./GroupPage";
import { QuickDrop } from "./QuickDrop";
import { Nearby } from "./Nearby";
import { RelayPage } from "./RelayAdmin";
import { AddLink } from "./AddLink";
import { groupChat, groupPreviewParts } from "../lib/group";
import { readAhead } from "../lib/wallCache";

type View =
  | { kind: "chat"; root: string }
  | { kind: "profile"; root: string; from?: string }
  | { kind: "add" }
  | { kind: "link" }
  | { kind: "group"; root?: string }
  | { kind: "settings" }
  | { kind: "relay"; relay: string }
  | { kind: "drop" }
  | { kind: "nearby" }
  | { kind: "none" };

export function Main(props: { status: Status; refreshStatus: () => void }) {
  const [people, { refetch: refetchPeople }] = createResource(api.contacts);
  const [groups, { refetch: refetchGroups }] = createResource(api.groups);
  const [invites, { refetch: refetchInvites }] = createResource(api.groupInvites);
  const refetch = () => {
    refetchPeople();
    refetchGroups();
    refetchInvites();
  };
  // Contacts and groups together: a group is a chat whose root is its id.
  const contacts = () => (people() ? [...people()!, ...(groups() ?? []).map(groupChat)] : undefined);
  // Chat wallpapers are read (and pictures decoded) before a chat opens, so switching paints
  // the wallpaper with the chat. Chats already read are skipped.
  createEffect(() => {
    const roots = (contacts() ?? []).filter((c) => c.state === "approved").map((c) => c.root_hex);
    void readAhead(roots, (r) => api.wallpaper(r));
  });
  const [loopback, { refetch: refetchLoopback }] = createResource(api.loopbackState);
  const [hideLoopback, setHideLoopback] = createSignal(localStorage.getItem("hide-loopback") === "1");
  const [loopbackError, setLoopbackError] = createSignal("");
  const [view, setView] = createSignal<View>({ kind: "none" });
  const [tick, setTick] = createSignal(0);
  const [announce, setAnnounce] = createSignal("");
  const [searching, setSearching] = createSignal(false);
  // Waves waiting on Nearby, for the dot on its button.
  const [waves, setWaves] = createSignal(0);

  onMount(async () => {
    const stop = await api.onEvent((e) => {
      refetch();
      refetchLoopback();
      setTick((t) => t + 1);
      const who = contacts()?.find((c) => c.root_hex === e.contact_hex)?.name ?? "Someone";
      if (e.kind === "request") setAnnounce(`${who} wants to chat with you.`);
      if (e.kind === "accepted") setAnnounce(`${who} accepted your request.`);
      if (e.kind === "group_invite") setAnnounce("You have an invite to a group.");
    });
    const countWaves = () =>
      api
        .nearbyState()
        .then((s) => setWaves(s.on ? s.people.filter((p) => p.status === "asked").length + s.more_waiting : 0))
        .catch(() => undefined);
    const stopNearby = await api.onNearby(countWaves);
    onCleanup(() => {
      stop();
      stopNearby();
    });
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
            <button class="icon" aria-label="New group" title="New group" onClick={() => setView({ kind: "group" })}>
              👥
            </button>
            <button class="icon" aria-label="Add a contact" title="Add a contact" onClick={() => setView({ kind: "add" })}>
              ＋
            </button>
            <button class="icon" aria-label="Add from a link" title="Add from a link: contacts, relay invites, new devices" onClick={() => setView({ kind: "link" })}>
              🔗
            </button>
            <button
              class="icon dot-host"
              aria-label={waves() > 0 ? `Nearby, ${waves()} ${waves() === 1 ? "wave" : "waves"} waiting` : "Nearby"}
              title="Nearby: chat with people on this Wi-Fi"
              onClick={() => setView({ kind: "nearby" })}
            >
              📡
              <Show when={waves() > 0}>
                <span class="dot" aria-hidden="true" />
              </Show>
            </button>
            <button class="icon" aria-label="Quick Drop" title="Quick Drop: files to your other devices" onClick={() => setView({ kind: "drop" })}>
              ⇪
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
        <Search contacts={contacts() ?? []} tick={tick()} open={(r) => setView({ kind: "chat", root: r })} searching={setSearching} />
        <div class="list" role="presentation" hidden={searching()}>
          <Invites items={invites() ?? []} contacts={contacts() ?? []} answered={(uid, joined) => {
            refetch();
            if (joined) setAnnounce("You accepted. You'll be in the group once its admin adds you.");
            void uid;
          }} />
          <Group title="Wants to chat" tick={tick()} items={byState("requested_in")} view={view()} open={(r) => setView({ kind: "chat", root: r })} sub={(c) => c.note || "New contact request"} />
          <Group
            title="Chats"
            tick={tick()}
            items={sorted()}
            view={view()}
            open={(r) => setView({ kind: "chat", root: r })}
            sub={(c) => {
              if (!c.group) return preview(c.last);
              const p = groupPreviewParts(c.group, preview(c.last && { ...c.last, outgoing: false }));
              return p.sender ? (
                <>
                  <span class="sub-sender">{p.sender}: </span>
                  {p.text}
                </>
              ) : (
                p.text
              );
            }}
            time
          />
          <Group title="Waiting for them to accept" tick={tick()} items={byState("requested_out")} view={view()} open={(r) => setView({ kind: "chat", root: r })} sub={() => "Request sent"} />
          <Show when={contacts() && contacts()!.length === 0}>
            <div class="empty">
              <p>No contacts yet.</p>
              <p class="hint">Pair with a code, scan a QR code or swap links.</p>
              <button class="primary" onClick={() => setView({ kind: "add" })}>
                Add a contact
              </button>
            </div>
          </Show>
          <Show when={people.error}>
            <p class="error" role="alert">
              {errorText(people.error)}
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
                contacts={contacts() ?? []}
                tick={tick()}
                back={() => setView({ kind: "none" })}
                changed={() => refetch()}
                openProfile={() =>
                  setView(c().group ? { kind: "group", root: c().root_hex } : { kind: "profile", root: c().root_hex })
                }
                openPerson={(person) => setView({ kind: "profile", root: person, from: c().root_hex })}
              />
            )}
          </Match>
          <Match when={view().kind === "profile" && view()}>
            {(v) => (
              <Profile
                root={(v() as { root: string }).root}
                tick={tick()}
                back={() => {
                  const p = v() as { root: string; from?: string };
                  setView({ kind: "chat", root: p.from ?? p.root });
                }}
                changed={() => refetch()}
              />
            )}
          </Match>
          <Match when={view().kind === "group" && view()}>
            {(v) => {
              const root = (v() as { root?: string }).root;
              return (
                <GroupPage
                  group={root ? groups()?.find((g) => g.uid_hex === root) : undefined}
                  contacts={contacts() ?? []}
                  back={() => setView(root ? { kind: "chat", root } : { kind: "none" })}
                  done={(uid) => {
                    refetch();
                    setView({ kind: "chat", root: uid });
                  }}
                />
              );
            }}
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
          <Match when={view().kind === "link"}>
            <AddLink
              back={() => setView({ kind: "none" })}
              contactAdded={(root) => {
                refetch();
                setView({ kind: "chat", root });
              }}
              openChat={(root) => setView({ kind: "chat", root })}
              openRelay={(relay) => setView({ kind: "relay", relay })}
              openDevices={() => setView({ kind: "settings" })}
              openAddContact={() => setView({ kind: "add" })}
            />
          </Match>
          <Match when={view().kind === "nearby"}>
            <Nearby back={() => setView({ kind: "none" })} contactAdded={refetch} />
          </Match>
          <Match when={view().kind === "drop"}>
            <QuickDrop back={() => setView({ kind: "none" })} />
          </Match>
          <Match when={view().kind === "settings"}>
            <SettingsPage
              status={props.status}
              tick={tick()}
              back={() => setView({ kind: "none" })}
              changed={props.refreshStatus}
              openRelay={(relay) => setView({ kind: "relay", relay })}
            />
          </Match>
          <Match when={view().kind === "relay" && view()}>
            {(v) => <RelayPage relay={(v() as { relay: string }).relay} back={() => setView({ kind: "settings" })} />}
          </Match>
        </Switch>
      </main>
      <div class="visually-hidden" aria-live="polite">
        {announce()}
      </div>
    </div>
  );
}

/** Invites into groups, waiting for an answer (PROTOCOL §4.8.8). Nothing joins until you accept. */
function Invites(props: { items: GroupInvite[]; contacts: Contact[]; answered: (uid: string, joined: boolean) => void }) {
  const [error, setError] = createSignal("");
  const [busy, setBusy] = createSignal("");
  const nameOf = (root: string) => props.contacts.find((c) => c.root_hex === root)?.name;
  const answer = async (i: GroupInvite, accept: boolean) => {
    setError("");
    setBusy(i.group_hex);
    try {
      await api.answerGroupInvite(i.group_hex, accept);
      props.answered(i.group_hex, accept);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  };
  const people = (i: GroupInvite) => {
    const known = i.members.map(nameOf).filter((n): n is string => !!n);
    const rest = i.members.length - known.length;
    return known.length ? `${known.join(", ")}${rest > 0 ? ` and ${rest} more` : ""}` : `${i.members.length} people`;
  };
  return (
    <Show when={props.items.length > 0}>
      <h2 class="section-title">Group invites</h2>
      <ul class="list" style={{ padding: 0 }}>
        <For each={props.items}>
          {(i) => (
            <li class="invite" aria-labelledby={`invite-${i.group_hex}`}>
              <span class="text">
                <span class="name" id={`invite-${i.group_hex}`}>
                  <GroupIcon />
                  <span class="name-text">{i.title || "A group"}</span>
                </span>
                <span class="sub">
                  {i.from_name} invites you · {people(i)}
                </span>
              </span>
              <span class="row">
                <button class="primary" disabled={busy() === i.group_hex} onClick={() => answer(i, true)}>
                  Join
                </button>
                <button disabled={busy() === i.group_hex} onClick={() => answer(i, false)}>
                  Decline
                </button>
              </span>
            </li>
          )}
        </For>
      </ul>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
    </Show>
  );
}

function Group(props: {
  title: string;
  items: Contact[];
  view: View;
  open: (root: string) => void;
  sub: (c: Contact) => JSX.Element;
  time?: boolean;
  tick: number;
}) {
  // Read `tick` so a mute that runs out shows at the next refresh of the list.
  const mutedNow = (c: Contact) => props.tick >= 0 && isMuted(c.muted_until_ms);
  return (
    <Show when={props.items.length > 0}>
      <h2 class="section-title">{props.title}</h2>
      <ul class="list" style={{ padding: 0 }}>
        <For each={props.items}>
          {(c) => (
            <li>
              <button
                aria-current={
                  (props.view.kind === "chat" || props.view.kind === "profile") && props.view.root === c.root_hex
                    ? "true"
                    : undefined
                }
                onClick={() => props.open(c.root_hex)}
              >
                <Avatar root={c.root_hex} sha={c.avatar} name={c.name} group={Boolean(c.group)} tick={props.tick} />
                <span class="text">
                  <span class="name">
                    <Show when={c.group}>
                      <GroupIcon />
                    </Show>
                    <span class="name-text">{c.name || "Unnamed"}</span>
                    <Badges bits={c.badges} />
                    <Show when={mutedNow(c)}>
                      <span class="muted-mark" role="img" aria-label="Muted" title={mutedLabel(c.muted_until_ms)}>
                        🔕
                      </span>
                    </Show>
                  </span>
                  <span class="sub">{props.sub(c)}</span>
                </span>
                <Show when={props.time && c.last}>
                  <span class="trail">
                    <span class="when">
                      <Show when={c.last!.outgoing && !c.last!.deleted}>
                        <StatusIcon state={tickOf(c.last!)} />
                      </Show>
                      <span>{messageTime(c.last!.hlc_ms)}</span>
                    </span>
                    <Show when={c.unread > 0}>
                      <span class="unread" classList={{ quiet: mutedNow(c) }} aria-label={`${c.unread} unread`}>
                        {c.unread > 99 ? "99+" : c.unread}
                      </span>
                    </Show>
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

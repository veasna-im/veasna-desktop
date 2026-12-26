// Nearby: chat with people on this network who have Nearby open (PROTOCOL §6.6). Off until the
// person turns it on; on while this page is open, or up to 30 minutes after with "Stay visible".
import { createEffect, createResource, createSignal, For, on, onCleanup, onMount, Show, untrack } from "solid-js";
import { api, errorText, type NearbyPerson } from "../api";
import { composerNote, NEARBY_EMOJI, personLine, sortPeople, stayLeft } from "../lib/nearby";
import { messageTime } from "../lib/format";

export function Nearby(props: { back: () => void; contactAdded: () => void }) {
  const [state, { refetch, mutate }] = createResource(api.nearbyState);
  const [chat, setChat] = createSignal<string | null>(null);
  const [error, setError] = createSignal("");
  const [editing, setEditing] = createSignal(false);
  const [now, setNow] = createSignal(Date.now());

  onMount(async () => {
    const stop = await api.onNearby(() => refetch());
    const t = setInterval(() => {
      setNow(Date.now());
      refetch();
    }, 5000);
    onCleanup(() => {
      stop();
      clearInterval(t);
      // Leaving the page turns Nearby off, unless it should stay visible.
      api.nearbyClose().catch(() => undefined);
    });
  });

  const person = (key: string) => state()?.people.find((p) => p.key_hex === key);

  return (
    <>
      <header>
        <div class="row">
          <button
            class="icon"
            aria-label={chat() ? "Back to people nearby" : "Back to chats"}
            onClick={() => (chat() ? setChat(null) : props.back())}
          >
            ←
          </button>
          <h2>
            <Show when={chat() ? person(chat()!) : undefined} fallback="Nearby" keyed>
              {(p) => (
                <>
                  <span aria-hidden="true">{p.emoji} </span>
                  {p.name || "Someone"}
                </>
              )}
            </Show>
          </h2>
        </div>
      </header>
      <Show
        when={state()?.on}
        fallback={
          <Setup
            name={state()?.name ?? ""}
            emoji={state()?.emoji ?? "👋"}
            action="Be visible on Nearby"
            done={(s) => {
              mutate(s);
              setError("");
            }}
          />
        }
      >
        <Show
          when={chat()}
          fallback={
            <div class="page">
              <Show
                when={!editing()}
                fallback={
                  <Setup
                    name={state()!.name}
                    emoji={state()!.emoji}
                    action="Save"
                    done={(s) => {
                      mutate(s);
                      setEditing(false);
                    }}
                  />
                }
              >
                <section class="section nearby-me" aria-label="How you show on Nearby">
                  <p>
                    Visible as{" "}
                    <strong>
                      <span aria-hidden="true">{state()!.emoji} </span>
                      {state()!.name}
                    </strong>{" "}
                    <button class="link" onClick={() => setEditing(true)}>
                      Change
                    </button>
                  </p>
                  <div class="row wrap">
                    <button
                      type="button"
                      onClick={async () => {
                        setError("");
                        await api.nearbyShake().catch((e) => setError(errorText(e)));
                        refetch();
                      }}
                    >
                      Shake to find
                    </button>
                    <Show
                      when={stayLeft(state()!.visible_until_ms, now())}
                      fallback={
                        <button
                          onClick={async () => {
                            await api.nearbyStay(30).catch((e) => setError(errorText(e)));
                            refetch();
                          }}
                        >
                          Stay visible for 30 minutes
                        </button>
                      }
                    >
                      {(left) => (
                        <>
                          <span>Stays visible {left()} after you leave.</span>
                          <button
                            onClick={async () => {
                              await api.nearbyStay(0).catch(() => undefined);
                              refetch();
                            }}
                          >
                            Don't stay
                          </button>
                        </>
                      )}
                    </Show>
                    <button
                      class="danger"
                      onClick={async () => {
                        await api.nearbyStop();
                        refetch();
                      }}
                    >
                      Stop
                    </button>
                  </div>
                  <p class="muted">Anyone on this network who opens Nearby can see this name. Your chats are gone when you stop.</p>
                </section>
              </Show>

              <section class="section" aria-labelledby="nb-people">
                <h3 id="nb-people">People here</h3>
                <ul class="device-list">
                  <For
                    each={sortPeople(state()!.people)}
                    fallback={<li class="muted">Nobody yet. People on this Wi-Fi show up here when they open Nearby in Veasna Lite or Nokor IM.</li>}
                  >
                    {(p) => <PersonRow p={p} open={() => setChat(p.key_hex)} changed={refetch} error={setError} />}
                  </For>
                </ul>
                <Show when={state()!.more_waiting > 0}>
                  <p class="muted">{state()!.more_waiting} more waves waiting.</p>
                </Show>
              </section>
              <Show when={error()}>
                <p class="error" role="alert">
                  {error()}
                </p>
              </Show>
            </div>
          }
        >
          {(key) => (
            <NearbyChat
              p={person(key())}
              keyHex={key()}
              changed={refetch}
              left={() => setChat(null)}
              contactAdded={props.contactAdded}
            />
          )}
        </Show>
      </Show>
    </>
  );
}

/** The name and emoji to show, and the privacy note. */
function Setup(props: { name: string; emoji: string; action: string; done: (s: Awaited<ReturnType<typeof api.nearbyOpen>>) => void }) {
  // The first values only: what the person types wins after that.
  const [name, setName] = createSignal(untrack(() => props.name));
  const [emoji, setEmoji] = createSignal(untrack(() => props.emoji) || "👋");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  createEffect(on(() => props.name, (n) => n && !name() && setName(n)));
  const go = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      props.done(await api.nearbyOpen(name(), emoji()));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form class="page" onSubmit={go}>
      <p>Chat with people on this Wi-Fi who also have Nearby open, in Veasna Lite or Nokor IM. Your account isn't shared, and nothing is kept.</p>
      <label for="nb-name">Name to show</label>
      <input id="nb-name" type="text" maxLength={40} value={name()} onInput={(e) => setName(e.currentTarget.value)} autocomplete="off" />
      <fieldset class="emoji-pick">
        <legend>Emoji</legend>
        <For each={NEARBY_EMOJI}>
          {(em) => (
            <button type="button" class="icon" aria-pressed={emoji() === em} aria-label={`Emoji ${em}`} onClick={() => setEmoji(em)}>
              {em}
            </button>
          )}
        </For>
      </fieldset>
      <p class="muted">Anyone on this network who opens Nearby can see this name. You see others only while you are visible.</p>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
      <div class="form-actions">
        <button class="primary" type="submit" disabled={busy() || !name().trim()}>
          {props.action}
        </button>
      </div>
    </form>
  );
}

function PersonRow(props: { p: NearbyPerson; open: () => void; changed: () => void; error: (e: string) => void }) {
  const answer = async (a: "accept" | "ignore" | "block") => {
    try {
      await api.nearbyAnswer(props.p.key_hex, a);
      if (a === "accept") props.open();
    } catch (e) {
      props.error(errorText(e));
    }
    props.changed();
  };
  const name = () => props.p.name || "Someone";
  return (
    <li classList={{ away: !props.p.here }}>
      <span class="text">
        <strong>
          <span aria-hidden="true">{props.p.emoji} </span>
          {name()}
        </strong>
        <Show when={props.p.unread > 0}>
          <span class="unread" aria-label={`${props.p.unread} new`}>
            {props.p.unread}
          </span>
        </Show>
        <br />
        <span class="muted">{personLine(props.p)}</span>
      </span>
      <span class="row">
        <Show
          when={props.p.status === "asked"}
          fallback={
            <button onClick={props.open} aria-label={props.p.status === "new" ? `Wave to ${name()}` : `Open the chat with ${name()}`}>
              {props.p.status === "new" ? "Wave" : "Open"}
            </button>
          }
        >
          <button class="primary" onClick={() => answer("accept")} aria-label={`Accept ${name()}'s wave`}>
            Accept
          </button>
          <button onClick={() => answer("ignore")} aria-label={`Ignore ${name()}'s wave`}>
            Ignore
          </button>
          <button class="danger" onClick={() => answer("block")} aria-label={`Block ${name()}`}>
            Block
          </button>
        </Show>
      </span>
    </li>
  );
}

function NearbyChat(props: { p: NearbyPerson | undefined; keyHex: string; changed: () => void; left: () => void; contactAdded: () => void }) {
  const [messages, { refetch }] = createResource(
    () => [props.keyHex, props.p?.last_ms, props.p?.status] as const,
    ([k]) => api.nearbyMessages(k),
  );
  const [text, setText] = createSignal("");
  const [error, setError] = createSignal("");
  const [note, setNote] = createSignal("");
  let list: HTMLOListElement | undefined;
  createEffect(on(messages, () => list?.scrollTo({ top: list.scrollHeight })));

  const send = async (e: Event) => {
    e.preventDefault();
    const t = text().trim();
    if (!t) return;
    setError("");
    try {
      await api.nearbySend(props.keyHex, t);
      setText("");
      props.changed();
      refetch();
    } catch (err) {
      setError(errorText(err));
    }
  };
  const addContact = async () => {
    setError("");
    try {
      const added = await api.nearbyAddContact(props.keyHex);
      setNote(added ? "Added to your contacts." : "Sent. They are added once they tap Add as contact too.");
      if (added) props.contactAdded();
      props.changed();
    } catch (err) {
      setError(errorText(err));
    }
  };
  const waving = () => props.p?.status === "new";
  return (
    <div class="chat-pane">
      <Show when={props.p?.status === "open"}>
        <div class="banner" role="note">
          <Show
            when={props.p!.i_offered_contact}
            fallback={
              <>
                <p>{props.p!.they_offer_contact ? `${props.p!.name} wants to add you as a contact.` : "Want to keep in touch? Both of you tap Add as contact."}</p>
                <button onClick={addContact}>Add as contact</button>
              </>
            }
          >
            <p>{note() || (props.p!.they_offer_contact ? "Added to your contacts." : "Waiting for them to tap Add as contact too.")}</p>
          </Show>
          <button
            class="link danger"
            onClick={async () => {
              await api.nearbyAnswer(props.keyHex, "block").catch(() => undefined);
              props.changed();
              props.left();
            }}
          >
            Block
          </button>
        </div>
      </Show>
      <ol class="messages" ref={list} aria-label={`Messages with ${props.p?.name ?? "someone nearby"}`} aria-live="polite">
        <Show when={(messages() ?? []).length === 0}>
          <li class="empty muted">{waving() ? "Say hi. Your first message is a wave: they choose whether to chat." : "No messages yet."}</li>
        </Show>
        <For each={messages()}>
          {(m) => (
            <li class="msg" classList={{ out: m.mine }}>
              <span>{m.text}</span>
              <span class="meta">{messageTime(m.at_ms)}</span>
            </li>
          )}
        </For>
      </ol>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
      <Show
        when={!composerNote(props.p)}
        fallback={<p class="muted composer-note">{composerNote(props.p)}</p>}
      >
        <form class="composer" onSubmit={send}>
          <label for="nb-composer" class="visually-hidden">
            {waving() ? "Wave" : "Message"}
          </label>
          <textarea
            id="nb-composer"
            rows={1}
            maxLength={waving() ? 300 : 1000}
            placeholder={waving() ? "Say hi (a wave)" : "Write a message"}
            value={text()}
            onInput={(e) => setText(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) send(e);
            }}
          />
          <button class="primary" type="submit" disabled={!text().trim()}>
            {waving() ? "Wave" : "Send"}
          </button>
        </form>
      </Show>
    </div>
  );
}

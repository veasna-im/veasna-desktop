import { ChatPaper } from "../ui/Appearance";
// A contact's profile: picture, name and badges, reputation, and the numbers to check who they are.
import { createEffect, createResource, createSignal, For, on, Show } from "solid-js";
import { api, errorText, type Person } from "../api";
import { badgesOf, BIT, levelHint } from "../lib/badges";
import { grouped } from "../lib/format";
import { Avatar } from "../ui/Avatar";
import { Badges } from "../ui/Badges";
import { EndorseSection, NameCertLine } from "./Reputation";
import { pqLine } from "../lib/pq";

export function Profile(props: { root: string; tick: number; back: () => void; changed: () => void }) {
  // The stored view at once, then the relay's latest.
  const [person, { mutate, refetch }] = createResource(() => props.root, (r) => api.person(r));
  const [checking, setChecking] = createSignal(true);
  const [error, setError] = createSignal("");
  const [confirmBlock, setConfirmBlock] = createSignal(false);

  createEffect(
    on(
      () => props.root,
      async (r) => {
        setChecking(true);
        try {
          mutate(await api.refreshPerson(r));
        } catch {
          // The stored view stays.
        } finally {
          setChecking(false);
        }
      },
    ),
  );
  createEffect(on(() => props.tick, () => refetch(), { defer: true }));

  const block = async () => {
    setError("");
    try {
      await api.blockContact(props.root);
      props.changed();
      props.back();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <>
      <header>
        <div class="row">
          <button class="icon" aria-label="Back to the chat" onClick={() => props.back()}>
            ←
          </button>
          <h2>Profile</h2>
        </div>
      </header>
      <div class="page">
        <ChatPaper root={props.root} />
        <Show when={person()}>
          {(p) => <Card p={p()} tick={props.tick} checking={checking()} />}
        </Show>
        <Show when={person() && !person()!.own}>
          <Show when={person()!.reputation?.username}>
            <section class="section" aria-labelledby="cert-title">
              <h3 id="cert-title">@@{person()!.reputation!.username}</h3>
              <NameCertLine root={props.root} tick={props.tick} />
            </section>
          </Show>
          <EndorseSection root={props.root} name={person()!.name} tick={props.tick} />
          <section class="section" aria-labelledby="safety-title">
            <h3 id="safety-title">Safety number</h3>
            <p>
              Compare this number with the one {person()!.name ? `${person()!.name} sees` : "they see"} for you, in person or
              on a call. If they match, nobody is in between.
            </p>
            <p class="mono">{grouped(person()!.safety_number)}</p>
            <Show when={pqLine(person()!.pq_status, person()!.name)}>
              {(l) => (
                <p class="pq-line">
                  <strong>{l().title}.</strong> {l().text}
                </p>
              )}
            </Show>
          </section>
          <section class="section" aria-labelledby="block-title">
            <h3 id="block-title">Block</h3>
            <Show
              when={confirmBlock()}
              fallback={
                <button class="danger" onClick={() => setConfirmBlock(true)}>
                  Block {person()!.name || "this person"}…
                </button>
              }
            >
              <p>Nothing from {person()!.name || "them"} will reach you any more. You can unblock them later in Settings.</p>
              <div class="form-actions">
                <button onClick={() => setConfirmBlock(false)}>Cancel</button>
                <button class="danger" onClick={block}>
                  Block
                </button>
              </div>
            </Show>
          </section>
        </Show>
        <Show when={error() || person.error}>
          <p class="error" role="alert">
            {error() || errorText(person.error)}
          </p>
        </Show>
      </div>
    </>
  );
}

/** The top of a profile: picture, name with badges, reputation and fingerprint. */
export function Card(props: { p: Person; tick: number; checking: boolean }) {
  const rep = () => props.p.reputation;
  return (
    <>
      <section class="profile-card" aria-labelledby="person-name">
        <Avatar root={props.p.own ? "" : props.p.root_hex} sha={props.p.avatar} name={props.p.name} size="lg" tick={props.tick} />
        <h3 id="person-name" class="person-name">
          <span>{props.p.name || "Unnamed"}</span>
          <Badges bits={props.p.badges} />
        </h3>
        <Show when={rep()?.username}>
          <p class="mono username">@@{rep()!.username}</p>
        </Show>
        <p class="muted">
          Fingerprint: <span class="mono">{grouped(props.p.fingerprint)}</span>
        </p>
      </section>
      <section class="section" aria-labelledby="rep-title">
        <h3 id="rep-title">Reputation</h3>
        <Show
          when={rep()}
          fallback={
            <p class="muted" aria-live="polite">
              {props.checking ? "Asking a relay…" : "Not known yet. A relay vouches for it once Veasna Lite reaches one."}
            </p>
          }
        >
          {(r) => (
            <>
              <p class="level">
                <strong>{r().level_name}</strong>
                <span class="muted"> · level {r().level} of 4</span>
                <Show when={props.p.own}>
                  <span class="muted"> · {r().score} points</span>
                </Show>
              </p>
              <p class="muted">{levelHint(r().level)}</p>
            </>
          )}
        </Show>
      </section>
      <Show when={badgesOf(props.p.badges).length > 0}>
        <section class="section" aria-labelledby="badges-title">
          <h3 id="badges-title">Badges</h3>
          <ul class="badge-list">
            <For each={badgesOf(props.p.badges)}>
              {(b) => (
                <li>
                  <Badges bits={BIT[b.kind]} />
                  <span>
                    <strong>{b.label}</strong> <span class="muted">{b.explain}</span>
                  </span>
                </li>
              )}
            </For>
          </ul>
          <p class="muted">Badges are signed by the Veasna project owner. They give no special rights.</p>
        </section>
      </Show>
    </>
  );
}

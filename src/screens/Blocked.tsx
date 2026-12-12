// Settings → Blocked people: the people you blocked, and unblocking them.
import { createEffect, createResource, createSignal, For, on, Show } from "solid-js";
import { api, errorText } from "../api";

export function BlockedSection(props: { tick: number; changed?: () => void }) {
  const [contacts, { refetch }] = createResource(api.contacts);
  const [error, setError] = createSignal("");
  const [done, setDone] = createSignal("");
  createEffect(on(() => props.tick, () => refetch(), { defer: true }));
  const blocked = () => (contacts() ?? []).filter((c) => c.state === "blocked");

  const unblock = async (root: string, name: string) => {
    setError("");
    setDone("");
    try {
      await api.unblockContact(root);
      setDone(`You unblocked ${name || "them"}. They can send you a new request.`);
      refetch();
      props.changed?.();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <Show when={blocked().length > 0 || done()}>
      <section class="section" aria-labelledby="blocked-title">
        <h3 id="blocked-title">Blocked people</h3>
        <Show when={blocked().length > 0}>
          <p class="muted">Nothing from them reaches you. Unblocking doesn't make them a contact again: they can send a new request.</p>
          <ul class="device-list">
            <For each={blocked()}>
              {(c) => (
                <li>
                  <span class="text">
                    <strong>{c.name || "Unnamed"}</strong>
                    <span class="muted mono"> {c.fingerprint}</span>
                  </span>
                  <button onClick={() => unblock(c.root_hex, c.name)} aria-label={`Unblock ${c.name || "this person"}`}>
                    Unblock
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <p class="muted" aria-live="polite">
          {done()}
        </p>
        <Show when={error()}>
          <p class="error" role="alert">
            {error()}
          </p>
        </Show>
      </section>
    </Show>
  );
}

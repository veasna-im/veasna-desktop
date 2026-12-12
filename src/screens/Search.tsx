// The search box above the chat list: contacts by name, and messages by their words.
import { createEffect, createSignal, For, on, Show } from "solid-js";
import { api, errorText, type Contact, type SearchHit } from "../api";
import { messageTime } from "../lib/format";
import { Avatar } from "../ui/Avatar";

export function Search(props: {
  contacts: Contact[];
  tick: number;
  open: (root: string) => void;
  searching: (on: boolean) => void;
}) {
  const [query, setQuery] = createSignal("");
  const [hits, setHits] = createSignal<SearchHit[]>([]);
  const [error, setError] = createSignal("");
  let seq = 0;

  const active = () => query().trim().length >= 2;
  createEffect(() => props.searching(active()));
  createEffect(
    on([query, () => props.tick], async ([q]) => {
      const mine = ++seq;
      setError("");
      if (q.trim().length < 2) return setHits([]);
      try {
        const found = await api.search(q);
        if (mine === seq) setHits(found);
      } catch (e) {
        if (mine === seq) setError(errorText(e));
      }
    }),
  );

  const people = () => {
    const q = query().trim().toLowerCase();
    return props.contacts.filter((c) => c.state !== "blocked" && c.name.toLowerCase().includes(q));
  };
  const snippet = (h: SearchHit) => {
    const f = h.message.file;
    const text = h.message.text || (f ? f.file_name : "");
    return (h.message.outgoing ? "You: " : "") + text;
  };

  return (
    <>
      <div class="search" role="search">
        <label for="search" class="visually-hidden">
          Search chats and messages
        </label>
        <input
          id="search"
          type="search"
          placeholder="Search"
          autocomplete="off"
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQuery("");
          }}
        />
      </div>
      <Show when={active()}>
        <div class="list search-results">
          <Show when={people().length > 0}>
            <h2 class="section-title">Contacts</h2>
            <ul class="list" style={{ padding: 0 }}>
              <For each={people()}>
                {(c) => (
                  <li>
                    <button onClick={() => { setQuery(""); props.open(c.root_hex); }}>
                      <Avatar root={c.root_hex} sha={c.avatar} name={c.name} tick={props.tick} />
                      <span class="text">
                        <span class="name">
                          <span class="name-text">{c.name || "Unnamed"}</span>
                        </span>
                      </span>
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <h2 class="section-title">Messages</h2>
          <Show when={hits().length > 0} fallback={<p class="muted empty-note" aria-live="polite">No messages with “{query().trim()}”.</p>}>
            <p class="visually-hidden" aria-live="polite">
              {hits().length === 1 ? "1 message found" : `${hits().length} messages found`}
            </p>
            <ul class="list" style={{ padding: 0 }}>
              <For each={hits()}>
                {(h) => {
                  const c = () => props.contacts.find((x) => x.root_hex === h.root_hex);
                  return (
                    <li>
                      <button onClick={() => { setQuery(""); props.open(h.root_hex); }}>
                        <Avatar root={h.root_hex} sha={c()?.avatar ?? null} name={h.name} tick={props.tick} />
                        <span class="text">
                          <span class="name">
                            <span class="name-text">{h.name || "Unnamed"}</span>
                          </span>
                          <span class="sub">{snippet(h)}</span>
                        </span>
                        <span class="trail">
                          <span class="when">
                            <span>{messageTime(h.message.hlc_ms)}</span>
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                }}
              </For>
            </ul>
          </Show>
          <Show when={error()}>
            <p class="error" role="alert">
              {error()}
            </p>
          </Show>
        </div>
      </Show>
    </>
  );
}

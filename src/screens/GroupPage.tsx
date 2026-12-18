import { ChatPaper } from "../ui/Appearance";
// A new group, or an existing group's name and people: pick contacts, rename, leave.
import { createSignal, For, Show } from "solid-js";
import { api, errorText, MAX_GROUP, type Contact, type Group } from "../api";
import { memberLine } from "../lib/group";
import { Avatar } from "../ui/Avatar";

export function GroupPage(props: {
  /** The group to show; none to start a new one. */
  group?: Group;
  contacts: Contact[];
  back: () => void;
  /** After creating or changing: the group's id. */
  done: (uid: string) => void;
}) {
  const g = () => props.group;
  const others = () => (g()?.members ?? []).filter((m) => !m.me).map((m) => m.root_hex);
  const [title, setTitle] = createSignal(g()?.title ?? "");
  const [picked, setPicked] = createSignal<string[]>(others());
  const [filter, setFilter] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [saved, setSaved] = createSignal("");
  const [confirmLeave, setConfirmLeave] = createSignal(false);

  const approved = () => props.contacts.filter((c) => c.state === "approved" && !c.group);
  // Members who aren't your contacts stay listed, so you can see them and take them out.
  const strangers = () => (g()?.members ?? []).filter((m) => !m.me && !approved().some((c) => c.root_hex === m.root_hex));
  const shown = () => approved().filter((c) => c.name.toLowerCase().includes(filter().trim().toLowerCase()));
  const toggle = (root: string) => {
    setSaved("");
    setPicked((p) => (p.includes(root) ? p.filter((r) => r !== root) : [...p, root]));
  };
  const full = () => picked().length + 1 >= MAX_GROUP;
  const changed = () => {
    const before = others().slice().sort().join();
    return title().trim() !== (g()?.title ?? "") || picked().slice().sort().join() !== before;
  };

  const save = async (e: Event) => {
    e.preventDefault();
    setError("");
    setSaved("");
    if (!title().trim()) {
      setError("Give the group a name.");
      return;
    }
    if (picked().length === 0) {
      setError("Pick at least one contact.");
      return;
    }
    setBusy(true);
    try {
      const cur = g();
      if (cur) {
        const sameMembers = picked().slice().sort().join() === others().slice().sort().join();
        await api.updateGroup(cur.uid_hex, title().trim() !== cur.title ? title().trim() : null, sameMembers ? null : picked());
        setSaved("Saved. Everyone in the group gets the change.");
        props.done(cur.uid_hex);
      } else {
        const made = await api.createGroup(title().trim(), picked());
        props.done(made.uid_hex);
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    const cur = g();
    if (!cur) return;
    setError("");
    try {
      await api.leaveGroup(cur.uid_hex);
      setConfirmLeave(false);
      props.done(cur.uid_hex);
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <>
      <header>
        <div class="row">
          <button class="icon" aria-label={g() ? "Back to the group" : "Back to chats"} onClick={() => props.back()}>
            ←
          </button>
          <h2>{g() ? "Group" : "New group"}</h2>
        </div>
      </header>
      <div class="page">
        <Show when={g()?.uid_hex}>{id => <ChatPaper root={id()} />}</Show>
        <Show
          when={!g()?.left}
          fallback={
            <section class="section">
              <h3>{g()?.title}</h3>
              <p class="muted">You left this group. Its messages stay on this computer, and nothing new reaches you.</p>
            </section>
          }
        >
          <form onSubmit={save}>
            <section class="section">
              <label for="group-title">Group name</label>
              <input
                id="group-title"
                type="text"
                maxLength={128}
                value={title()}
                onInput={(e) => {
                  setSaved("");
                  setTitle(e.currentTarget.value);
                }}
                placeholder="For example: Family"
              />
              <Show when={g()}>{(cur) => <p class="muted">{memberLine(cur())}</p>}</Show>
            </section>
            <section class="section" aria-labelledby="people-title">
              <h3 id="people-title">People</h3>
              <p class="muted">
                Up to {MAX_GROUP} people, you included. Everyone in the group can add and remove people. Messages go straight
                to each person's devices, so they arrive when both of you are online.
              </p>
              <Show when={approved().length > 8}>
                <label for="group-filter" class="visually-hidden">
                  Find a contact
                </label>
                <input id="group-filter" type="text" placeholder="Find a contact" value={filter()} onInput={(e) => setFilter(e.currentTarget.value)} />
              </Show>
              <ul class="pick-list">
                <For each={shown()} fallback={<li class="muted">Add contacts first, then make a group with them.</li>}>
                  {(c) => (
                    <li>
                      <label class="check pick">
                        <input
                          type="checkbox"
                          checked={picked().includes(c.root_hex)}
                          disabled={!picked().includes(c.root_hex) && full()}
                          onChange={() => toggle(c.root_hex)}
                        />
                        <Avatar root={c.root_hex} sha={c.avatar} name={c.name} />
                        <span>{c.name || "Unnamed"}</span>
                      </label>
                    </li>
                  )}
                </For>
                <For each={strangers()}>
                  {(m) => (
                    <li>
                      <label class="check pick">
                        <input type="checkbox" checked={picked().includes(m.root_hex)} onChange={() => toggle(m.root_hex)} />
                        <Avatar root={m.root_hex} sha={null} name={m.name} />
                        <span>
                          {m.name || "Someone"} <span class="muted">(not one of your contacts)</span>
                        </span>
                      </label>
                    </li>
                  )}
                </For>
              </ul>
              <Show when={full()}>
                <p class="muted">The group is full.</p>
              </Show>
            </section>
            <Show when={error()}>
              <p class="error" role="alert">
                {error()}
              </p>
            </Show>
            <p class="muted" aria-live="polite">
              {saved()}
            </p>
            <div class="form-actions">
              <button class="primary" type="submit" disabled={busy() || (!!g() && !changed())}>
                {busy() ? "Saving…" : g() ? "Save changes" : `Create group${picked().length ? ` with ${picked().length + 1} people` : ""}`}
              </button>
            </div>
          </form>
          <Show when={g()}>
            <section class="section">
              <h3>Leave</h3>
              <p class="muted">The others get a new key without you. The messages stay on this computer.</p>
              <Show
                when={confirmLeave()}
                fallback={
                  <button class="danger" onClick={() => setConfirmLeave(true)}>
                    Leave group
                  </button>
                }
              >
                <div class="row">
                  <button class="danger" onClick={leave}>
                    Yes, leave
                  </button>
                  <button onClick={() => setConfirmLeave(false)}>Cancel</button>
                </div>
              </Show>
            </section>
          </Show>
        </Show>
      </div>
    </>
  );
}

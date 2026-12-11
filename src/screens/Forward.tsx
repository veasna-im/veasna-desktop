// Forward a message: pick contacts, then send its text or file on to each of them.
import { createSignal, For, onMount, Show } from "solid-js";
import { api, errorText, type Contact, type Message } from "../api";
import { Avatar } from "../ui/Avatar";

export function Forward(props: { message: Message; contacts: Contact[]; close: (sent: boolean) => void }) {
  const [picked, setPicked] = createSignal<string[]>([]);
  const [filter, setFilter] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  let dialog: HTMLDialogElement | undefined;

  onMount(() => dialog?.showModal());

  const people = () =>
    props.contacts
      .filter((c) => c.state === "approved")
      .filter((c) => c.name.toLowerCase().includes(filter().trim().toLowerCase()));
  const toggle = (root: string) =>
    setPicked((p) => (p.includes(root) ? p.filter((r) => r !== root) : [...p, root]));
  const what = () =>
    props.message.file ? `the file ${props.message.file.file_name}` : `“${props.message.text.slice(0, 60)}${props.message.text.length > 60 ? "…" : ""}”`;

  const send = async (e: Event) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api.forward(props.message.id, picked());
      dialog?.close();
      props.close(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} class="forward" aria-labelledby="fwd-title" onCancel={() => props.close(false)}>
      <form onSubmit={send}>
        <h2 id="fwd-title">Forward</h2>
        <p class="muted">Send {what()} to:</p>
        <Show when={props.contacts.filter((c) => c.state === "approved").length > 6}>
          <label for="fwd-filter" class="visually-hidden">
            Find a contact
          </label>
          <input id="fwd-filter" type="text" placeholder="Find a contact" value={filter()} onInput={(e) => setFilter(e.currentTarget.value)} />
        </Show>
        <ul class="pick-list">
          <For each={people()} fallback={<li class="muted">No contacts to send it to.</li>}>
            {(c) => (
              <li>
                <label class="check pick">
                  <input type="checkbox" checked={picked().includes(c.root_hex)} onChange={() => toggle(c.root_hex)} />
                  <Avatar root={c.root_hex} sha={c.avatar} name={c.name} />
                  <span>{c.name || "Unnamed"}</span>
                </label>
              </li>
            )}
          </For>
        </ul>
        <Show when={error()}>
          <p class="error" role="alert">
            {error()}
          </p>
        </Show>
        <div class="form-actions">
          <button type="button" onClick={() => { dialog?.close(); props.close(false); }}>
            Cancel
          </button>
          <button class="primary" type="submit" disabled={picked().length === 0 || busy()}>
            {busy() ? "Sending…" : picked().length > 1 ? `Send to ${picked().length}` : "Send"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

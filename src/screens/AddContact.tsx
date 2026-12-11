// Add a contact: share my link, or paste theirs.
import { createResource, createSignal, Show } from "solid-js";
import { api, errorText } from "../api";

export function AddContact(props: { back: () => void; added: (root: string) => void }) {
  const [mine] = createResource(api.myLink);
  const [link, setLink] = createSignal("");
  const [note, setNote] = createSignal("");
  const [error, setError] = createSignal("");
  const [copied, setCopied] = createSignal(false);

  const copy = async () => {
    const l = mine();
    if (!l) return;
    try {
      await navigator.clipboard.writeText(l);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setError("Couldn't copy. Select the link and copy it yourself.");
    }
  };

  const add = async (e: Event) => {
    e.preventDefault();
    setError("");
    try {
      props.added(await api.addContact(link(), note()));
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <>
      <header>
        <div class="row">
          <button class="icon" aria-label="Back to chats" onClick={() => props.back()}>
            ←
          </button>
          <h2>Add a contact</h2>
        </div>
      </header>
      <div class="page">
        <section aria-labelledby="mine-title">
          <h3 id="mine-title">Your link</h3>
          <p>Send this link to someone so they can add you. It's safe to share: it holds no secrets.</p>
          <Show when={mine()} fallback={<p class="muted">{mine.error ? errorText(mine.error) : "Making your link…"}</p>}>
            <p class="mono" style={{ "user-select": "all" }}>{mine()}</p>
            <div class="row">
              <button onClick={copy}>Copy link</button>
              <span aria-live="polite" class="muted">{copied() ? "Copied." : ""}</span>
            </div>
          </Show>
        </section>
        <hr style={{ margin: "24px 0", border: "none", "border-top": "1px solid var(--border)" }} />
        <form onSubmit={add} aria-labelledby="theirs-title">
          <h3 id="theirs-title">Their link</h3>
          <div class="field">
            <label for="link">Paste the link they sent you</label>
            <textarea id="link" rows={3} spellcheck={false} value={link()} onInput={(e) => setLink(e.currentTarget.value)} />
          </div>
          <div class="field">
            <label for="note">A note with your request (optional)</label>
            <input id="note" type="text" maxLength={200} value={note()} onInput={(e) => setNote(e.currentTarget.value)} />
            <p class="hint">For example: "Hi, it's Dara from the office."</p>
          </div>
          <Show when={error()}>
            <p class="error" role="alert">
              {error()}
            </p>
          </Show>
          <button class="primary" type="submit" disabled={!link().trim()}>
            Send request
          </button>
        </form>
      </div>
    </>
  );
}

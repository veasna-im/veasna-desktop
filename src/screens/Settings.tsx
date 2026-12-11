// Settings: who I am, the backup, and how this computer reaches others.
import { createResource, createSignal, Show } from "solid-js";
import { api, errorText, type Settings, type Status } from "../api";
import { grouped } from "../lib/format";
import { Backup } from "./Onboarding";

export function SettingsPage(props: { status: Status; back: () => void; changed: () => void }) {
  const [settings, { refetch }] = createResource(api.getSettings);
  const [words, setWords] = createSignal<string[] | null>(null);
  const [error, setError] = createSignal("");
  const [saved, setSaved] = createSignal("");

  const showWords = async () => {
    setError("");
    try {
      setWords(await api.accountWords());
    } catch (e) {
      setError(errorText(e));
    }
  };

  const saveNetwork = async (e: Event) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const data = new FormData(form);
    const lines = (k: string) =>
      String(data.get(k) ?? "")
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
    const next: Settings = {
      ...(settings() as Settings),
      relays: lines("relays"),
      mailboxes: lines("mailboxes"),
      lan: data.get("lan") === "on",
    };
    setError("");
    setSaved("");
    try {
      await api.setSettings(next);
      refetch();
      setSaved("Saved. Veasna Lite reconnected with the new settings.");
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
          <h2>Settings</h2>
        </div>
      </header>
      <div class="page">
        <Show
          when={words()}
          fallback={
            <>
              <section aria-labelledby="me-title">
                <h3 id="me-title">You</h3>
                <p>
                  <strong>{props.status.name}</strong>
                </p>
                <p class="muted">
                  Your fingerprint: <span class="mono">{grouped(props.status.fingerprint)}</span>
                </p>
              </section>

              <section aria-labelledby="backup-title">
                <h3 id="backup-title">Your 24 words</h3>
                <p>
                  {props.status.backed_up
                    ? "You backed up your words. You can look at them again to check your copy."
                    : "You haven't backed up your words yet. Without them, you lose your account if this computer breaks."}
                </p>
                <button class={props.status.backed_up ? "" : "primary"} onClick={showWords}>
                  Show my 24 words
                </button>
                <Show when={props.status.key_home === "file"}>
                  <p class="hint">
                    This computer has no keychain, so the key that locks your messages is kept in a file only your user can
                    read.
                  </p>
                </Show>
              </section>

              <Show when={settings()}>
                {(s) => (
                  <form onSubmit={saveNetwork} aria-labelledby="net-title" style={{ "margin-top": "24px" }}>
                    <h3 id="net-title">Connections</h3>
                    <div class="field">
                      <label>
                        <input type="checkbox" name="lan" checked={s().lan} /> Find contacts on the same network
                      </label>
                      <p class="hint">Computers on the same Wi-Fi talk directly, without the internet.</p>
                    </div>
                    <div class="field">
                      <label for="relays">Relays (one per line)</label>
                      <textarea id="relays" name="relays" rows={2} spellcheck={false} value={s().relays.join("\n")} />
                      <p class="hint">
                        A relay helps contacts reach you from other networks. It can't read your messages. Leave empty to
                        stay on this network only.
                      </p>
                    </div>
                    <div class="field">
                      <label for="mailboxes">Keep messages while I'm offline (up to 2)</label>
                      <textarea id="mailboxes" name="mailboxes" rows={2} spellcheck={false} value={s().mailboxes.join("\n")} />
                      <p class="hint">
                        A relay that holds messages for you until you're back. Write its address, then #, then its id.
                      </p>
                    </div>
                    <Show when={error()}>
                      <p class="error" role="alert">
                        {error()}
                      </p>
                    </Show>
                    <p aria-live="polite" class="muted">
                      {saved()}
                    </p>
                    <button class="primary" type="submit">
                      Save connections
                    </button>
                  </form>
                )}
              </Show>
            </>
          }
        >
          {(w) => (
            <Backup
              words={w()}
              later
              done={() => {
                setWords(null);
                props.changed();
              }}
            />
          )}
        </Show>
      </div>
    </>
  );
}

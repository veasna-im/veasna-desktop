// Settings: who I am, the backup, and how this computer reaches others.
import { createResource, createSignal, onMount, Show } from "solid-js";
import { api, errorText, type Person, type Settings, type Status } from "../api";
import { open } from "@tauri-apps/plugin-dialog";
import { Card } from "./Profile";
import { Backup } from "./Onboarding";

export function SettingsPage(props: { status: Status; tick: number; back: () => void; changed: () => void }) {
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
              <You tick={props.tick} changed={props.changed} />

              <section class="section" aria-labelledby="backup-title">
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
                  <form class="section" onSubmit={saveNetwork} aria-labelledby="net-title">
                    <h3 id="net-title">Connections</h3>
                    <div class="field">
                      <label class="check">
                        <input type="checkbox" name="lan" checked={s().lan} aria-describedby="lan-hint" />
                        <span>Find contacts on the same network</span>
                      </label>
                      <p id="lan-hint" class="hint">Computers on the same Wi-Fi talk directly, without the internet.</p>
                    </div>
                    <div class="field">
                      <label for="relays">More relays (one per line, optional)</label>
                      <textarea id="relays" name="relays" rows={2} spellcheck={false} value={s().relays.join("\n")} />
                      <p class="hint">
                        Veasna Lite already uses the official relays, which help contacts reach you from other networks. A
                        relay can't read your messages. Add your own here if you run one.
                      </p>
                    </div>
                    <div class="field">
                      <label for="mailboxes">Keep messages while I'm offline (optional, up to 2)</label>
                      <textarea id="mailboxes" name="mailboxes" rows={2} spellcheck={false} value={s().mailboxes.join("\n")} />
                      <p class="hint">
                        The official relays already hold messages for you until you're back. To use your own instead, write
                        its address, then #, then its id.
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
                    <div class="form-actions end">
                      <button class="primary" type="submit">
                        Save connections
                      </button>
                    </div>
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

/** Your profile: what contacts see, and the form to change your name and picture. */
function You(props: { tick: number; changed: () => void }) {
  const [me, { mutate }] = createResource(() => api.person(""));
  const [checking, setChecking] = createSignal(true);
  const [name, setName] = createSignal<string | null>(null);
  const [picture, setPicture] = createSignal("");
  const [remove, setRemove] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [saved, setSaved] = createSignal("");

  onMount(async () => {
    try {
      mutate(await api.refreshPerson(""));
    } catch {
      // The stored view stays.
    } finally {
      setChecking(false);
    }
  });

  const choose = async () => {
    const path = await open({
      multiple: false,
      directory: false,
      title: "Choose your picture",
      filters: [{ name: "Pictures", extensions: ["jpg", "jpeg", "png", "webp", "gif"] }],
    });
    if (typeof path === "string") {
      setPicture(path);
      setRemove(false);
      setSaved("");
    }
  };

  const save = async (e: Event) => {
    e.preventDefault();
    const p = me();
    if (!p) return;
    setError("");
    setSaved("");
    setBusy(true);
    try {
      const next: Person = await api.setProfile(name() ?? p.name, picture(), remove());
      mutate({ ...next, reputation: next.reputation ?? p.reputation });
      setPicture("");
      setRemove(false);
      setName(null);
      setSaved("Saved. Your contacts get the change the next time they're reachable.");
      props.changed();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const fileName = () => picture().split(/[\\/]/).pop() ?? "";
  const dirty = () => (name() !== null && name() !== me()?.name) || picture() !== "" || remove();

  return (
    <Show when={me()}>
      {(p) => (
        <>
          <Card p={p()} tick={props.tick} checking={checking()} />
          <form class="section" onSubmit={save} aria-labelledby="edit-title">
            <h3 id="edit-title">Your name and picture</h3>
            <div class="field">
              <label for="my-name">Name</label>
              <input
                id="my-name"
                type="text"
                maxLength={64}
                autocomplete="nickname"
                value={name() ?? p().name}
                onInput={(e) => setName(e.currentTarget.value)}
              />
            </div>
            <div class="field">
              <span class="label" id="pic-label">
                Picture
              </span>
              <div class="row wrap" role="group" aria-labelledby="pic-label">
                <button type="button" onClick={choose}>
                  {p().avatar ? "Change picture…" : "Choose a picture…"}
                </button>
                <Show when={p().avatar && !remove()}>
                  <button type="button" onClick={() => { setRemove(true); setPicture(""); setSaved(""); }}>
                    Remove picture
                  </button>
                </Show>
              </div>
              <p class="hint" aria-live="polite">
                {remove()
                  ? "Your picture will be removed when you save."
                  : picture()
                    ? `New picture: ${fileName()}`
                    : "Contacts see it next to your name. Location and camera details are taken out before it is sent."}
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
            <div class="form-actions end">
              <button class="primary" type="submit" disabled={!dirty() || busy()}>
                {busy() ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </>
      )}
    </Show>
  );
}

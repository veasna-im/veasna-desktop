import { Appearance } from "../ui/Appearance";
// Settings: who I am, the backup, and how this computer reaches others.
import { createResource, createSignal, For, onMount, Show, untrack } from "solid-js";
import { builtinCredits } from "../stickers/data";
import { api, errorText, type Person, type Settings, type Status } from "../api";
import { open, save } from "@tauri-apps/plugin-dialog";
import { Card } from "./Profile";
import { DirectorySection, StandingSection } from "./Reputation";
import { Backup } from "./Onboarding";
import { DevicesSection } from "./Devices";
import { BlockedSection } from "./Blocked";
import { RelaysSection } from "./RelayAdmin";
import { autoPreviews, setAutoPreviews } from "../lib/previews";

export function SettingsPage(props: {
  status: Status;
  tick: number;
  back: () => void;
  changed: () => void;
  openRelay: (relay: string) => void;
}) {
  const [settings, { refetch }] = createResource(api.getSettings);
  const [words, setWords] = createSignal<string[] | null>(null);
  const [confirmCopy, setConfirmCopy] = createSignal(false);
  const [confirmSave, setConfirmSave] = createSignal(false);
  const [backupNote, setBackupNote] = createSignal("");
  const [backupError, setBackupError] = createSignal("");
  const [error, setError] = createSignal("");
  const [saved, setSaved] = createSignal("");

  const showWords = async () => {
    setError("");
    setBackupError("");
    setBackupNote("");
    try {
      setWords(await api.accountWords());
    } catch (e) {
      setBackupError(errorText(e));
    }
  };

  const saveWordsFile = async () => {
    setConfirmSave(false);
    setBackupError("");
    setBackupNote("");
    try {
      const path = await save({
        defaultPath: "veasna-24-words.txt",
        title: "Save your 24 recovery words",
        filters: [{ name: "Text file", extensions: ["txt"] }],
      });
      if (!path) return;
      await api.saveAccountWords(path);
      setBackupNote("Saved to text file. Keep this file private and offline.");
    } catch (e) {
      setBackupError(errorText(e));
    }
  };

  const copyWordsConfirmed = async () => {
    setBackupError("");
    setBackupNote("");
    try {
      const list = await api.accountWords();
      await navigator.clipboard.writeText(list.join(" "));
      setConfirmCopy(false);
      setBackupNote("Copied your 24 words to the clipboard. Clear your clipboard once you've saved them.");
    } catch (e) {
      setBackupError(errorText(e));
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
              <Appearance />
              <You tick={props.tick} changed={props.changed} />

              <section class="section" aria-labelledby="backup-title">
                <h3 id="backup-title">Your 24 words</h3>
                <p>
                  {props.status.backed_up
                    ? "You backed up your words. You can look at them again to check your copy."
                    : "You haven't backed up your words yet. Without them, you lose your account if this computer breaks."}
                </p>
                <div class="row wrap">
                  <button class={props.status.backed_up ? "" : "primary"} onClick={showWords}>
                    Show my 24 words
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBackupError("");
                      setBackupNote("");
                      setConfirmCopy(false);
                      setConfirmSave(true);
                    }}
                  >
                    Save to text file…
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBackupError("");
                      setBackupNote("");
                      setConfirmSave(false);
                      setConfirmCopy(true);
                    }}
                  >
                    Copy to clipboard
                  </button>
                </div>
                <Show when={confirmSave()}>
                  <div class="warning" role="alert" style={{ "margin-top": "0.75rem" }}>
                    <p>
                      <strong>Save your 24 words to a file?</strong> Anyone who opens the file can use your account. Keep it
                      off shared and cloud folders.
                    </p>
                    <div class="row wrap">
                      <button type="button" class="primary" onClick={() => void saveWordsFile()}>
                        Yes, save
                      </button>
                      <button type="button" onClick={() => setConfirmSave(false)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                </Show>
                <Show when={confirmCopy()}>
                  <div class="warning" role="alert" style={{ "margin-top": "0.75rem" }}>
                    <p>
                      <strong>Copy your 24 words to the clipboard?</strong> Other apps on this computer can read your
                      clipboard. Anyone with these words can access your account.
                    </p>
                    <div class="row wrap">
                      <button type="button" class="primary" onClick={() => void copyWordsConfirmed()}>
                        Yes, copy
                      </button>
                      <button type="button" onClick={() => setConfirmCopy(false)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                </Show>
                <Show when={backupError()}>
                  <p class="error" role="alert" style={{ "margin-top": "0.5rem" }}>
                    {backupError()}
                  </p>
                </Show>
                <Show when={backupNote()}>
                  <p class="muted" aria-live="polite" style={{ "margin-top": "0.5rem" }}>
                    {backupNote()}
                  </p>
                </Show>
                <Show when={props.status.key_home === "file"}>
                  <p class="hint">
                    This computer has no keychain, so the key that locks your messages is kept in a file only your user can
                    read.
                  </p>
                </Show>
              </section>

              <DevicesSection tick={props.tick} />

              <BlockedSection tick={props.tick} />

              <RelaysSection open={props.openRelay} tick={props.tick} />

              <Show when={settings()}>{(s) => <Notifications settings={s()} />}</Show>
              <LastSeen />
              <LinkPreviews />
              <About />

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

              <AccountsSection status={props.status} changed={props.changed} />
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
          <StandingSection tick={props.tick} changed={props.changed} />
          <DirectorySection hasPicture={!!p().avatar} />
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

/** Switch between local accounts, add another account, or sign out of the current one. */
function AccountsSection(props: { status: Status; changed: () => void }) {
  const [profiles, { refetch }] = createResource(api.listProfiles);
  const [busy, setBusy] = createSignal(false);
  const [confirmSignOut, setConfirmSignOut] = createSignal(false);
  const [err, setErr] = createSignal("");

  const switchTo = async (id: string) => {
    setErr("");
    setBusy(true);
    try {
      await api.switchProfile(id);
      props.changed();
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  };

  const addAnother = async () => {
    setErr("");
    setBusy(true);
    try {
      await api.beginAddProfile();
      props.changed();
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  };

  const doSignOut = async () => {
    setErr("");
    setBusy(true);
    try {
      await api.signOut();
      refetch();
      props.changed();
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  };

  return (
    <section class="section" aria-labelledby="accounts-title">
      <h3 id="accounts-title">Accounts</h3>
      <p class="muted">
        Keep more than one account on this computer and switch between them, or sign out of the current account.
      </p>
      <p class="muted">
        Only the current account is online. Messages to your other accounts arrive when you switch to them.
      </p>
      <Show when={(profiles()?.length ?? 0) > 0}>
        <ul class="pick-list" aria-label="Accounts on this computer">
          <For each={profiles()}>
            {(p) => (
              <li class="row" style={{ "justify-content": "space-between", "align-items": "center", padding: "6px 0" }}>
                <div>
                  <strong>{p.name || "Unnamed account"}</strong>
                  <Show when={p.active}>
                    {" "}
                    <span class="muted">(current)</span>
                  </Show>
                  <Show when={p.fingerprint}>
                    <div class="muted" style={{ "font-size": "0.82rem" }}>
                      {p.fingerprint}
                    </div>
                  </Show>
                </div>
                <Show when={!p.active}>
                  <button type="button" disabled={busy()} onClick={() => void switchTo(p.id)}>
                    {busy() ? "Switching…" : "Switch"}
                  </button>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <div class="row wrap" style={{ "margin-top": "0.75rem" }}>
        <button type="button" disabled={busy()} onClick={() => void addAnother()}>
          Add another account
        </button>
        <button
          type="button"
          class="danger"
          disabled={busy()}
          onClick={() => {
            setErr("");
            setConfirmSignOut(true);
          }}
        >
          Sign out
        </button>
      </div>
      <Show when={confirmSignOut()}>
        <div class="warning" role="alert" style={{ "margin-top": "0.75rem" }}>
          <p>
            <strong>Sign out of {props.status.name || "this account"}?</strong>{" "}
            {props.status.backed_up
              ? "This removes this account and its local messages from this computer. You can restore it anytime with your 24 words."
              : "You haven't backed up your 24 words yet! Signing out removes this account from this computer permanently unless you have your 24 words or another linked device."}
          </p>
          <div class="row wrap">
            <button type="button" class="danger" disabled={busy()} onClick={() => void doSignOut()}>
              {busy() ? "Signing out…" : "Yes, sign out"}
            </button>
            <button type="button" disabled={busy()} onClick={() => setConfirmSignOut(false)}>
              Cancel
            </button>
          </div>
        </div>
      </Show>
      <Show when={err()}>
        <p class="error" role="alert" style={{ "margin-top": "0.5rem" }}>
          {err()}
        </p>
      </Show>
    </section>
  );
}

/** Notifications: saved as soon as a box changes. */
function Notifications(props: { settings: Settings }) {
  // The saved choices are the starting point; after that the boxes own them.
  const first = untrack(() => props.settings);
  const [on, setOn] = createSignal(first.notify);
  const [text, setText] = createSignal(first.notify_text);
  const [note, setNote] = createSignal("");
  const save = async (n: boolean, t: boolean) => {
    setNote("");
    try {
      await api.setNotify(n, t);
      setOn(n);
      setText(t);
      setNote("Saved.");
    } catch (e) {
      setNote(errorText(e));
    }
  };
  return (
    <section class="section" aria-labelledby="notify-title">
      <h3 id="notify-title">Notifications</h3>
      <div class="field">
        <label class="check">
          <input
            type="checkbox"
            checked={on()}
            aria-describedby="notify-hint"
            onChange={(e) => save(e.currentTarget.checked, text())}
          />
          <span>Tell me about new messages and contact requests</span>
        </label>
        <p id="notify-hint" class="hint">
          Only while Veasna Lite is in the background. The number of unread messages also shows on the app icon.
        </p>
      </div>
      <div class="field">
        <label class="check">
          <input
            type="checkbox"
            checked={text()}
            disabled={!on()}
            aria-describedby="notify-text-hint"
            onChange={(e) => save(on(), e.currentTarget.checked)}
          />
          <span>Show the message text</span>
        </label>
        <p id="notify-text-hint" class="hint">
          Off: a notification only says who wrote. Anyone who can see your screen can read notifications.
        </p>
      </div>
      <p aria-live="polite" class="muted">
        {note()}
      </p>
    </section>
  );
}

/** Last seen & online (PROTOCOL §9.8): who may see it. Saved as soon as it changes. */
function LastSeen() {
  const [who] = createResource(() => api.statusVisibility());
  const [note, setNote] = createSignal("");
  const save = async (v: string) => {
    setNote("");
    try {
      await api.setStatusVisibility(v);
      setNote("Saved.");
    } catch (e) {
      setNote(errorText(e));
    }
  };
  return (
    <section class="section" aria-labelledby="lastseen-title">
      <h3 id="lastseen-title">Last seen & online</h3>
      <Show when={who()}>
        {(w) => (
          <div class="field">
            <label for="lastseen-who">Who can see when you're online</label>
            <select id="lastseen-who" aria-describedby="lastseen-hint" value={w()} onChange={(e) => save(e.currentTarget.value)}>
              <option value="everybody">Everybody</option>
              <option value="contacts">My contacts</option>
              <option value="nobody">Nobody</option>
            </select>
            <p id="lastseen-hint" class="hint">
              If you hide yours, you won't see anyone else's either: they show as "last seen recently".
            </p>
          </div>
        )}
      </Show>
      <p aria-live="polite" class="muted">
        {note()}
      </p>
    </section>
  );
}

/** Link previews: which ones load by themselves (veasna-desktop#42). Saved on this device. */
function LinkPreviews() {
  return (
    <section class="section" aria-labelledby="previews-title">
      <h3 id="previews-title">Link previews</h3>
      <div class="field">
        <label class="check">
          <input
            type="checkbox"
            checked={autoPreviews()}
            aria-describedby="previews-hint"
            onChange={(e) => setAutoPreviews(e.currentTarget.checked)}
          />
          <span>Load previews automatically for well-known sites</span>
        </label>
        <p id="previews-hint" class="hint">
          Only for a short list of sites built into the app: big ones such as YouTube, Wikipedia and
          GitHub, and also inmean.org and khs.biz. That site sees this computer ask; the person who
          sent the link doesn't, unless they run that site. Any other link shows its preview only
          after you press Preview.
        </p>
      </div>
    </section>
  );
}

/** Which build this is, so a tester can say exactly what they are running. */
function About() {
  const [version] = createResource(api.appVersion);
  return (
    <section class="section" aria-labelledby="about-title">
      <h3 id="about-title">About</h3>
      <p>
        Veasna Lite{" "}
        <Show when={version()} fallback="(version unknown)">
          {(v) => (v() === "0.0.0" ? "development build" : `version ${v()}`)}
        </Show>
      </p>
      <h4>Licences</h4>
      <ul class="muted small">
        <For each={builtinCredits}>
          {(c) => (
            <li>
              {c.credit}{" "}
              <button type="button" class="link small" onClick={() => void api.openUrl(c.licenceUrl)}>
                Licence
              </button>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}

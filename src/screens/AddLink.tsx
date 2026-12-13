// The Add box: paste or scan any Veasna link (a contact card, a relay admin invite, a new device
// asking to join) and see what it is before anything happens (PROTOCOL §3.6). Pairing codes have
// their own screen, under Add a contact.
import { createSignal, Match, Show, Switch } from "solid-js";
import { open } from "@tauri-apps/plugin-dialog";
import { api, errorText, type LinkInfo } from "../api";
import { CameraScanner } from "./CameraScanner";

export function AddLink(props: {
  back: () => void;
  contactAdded: (root: string) => void;
  openChat: (root: string) => void;
  openRelay: (relay: string) => void;
  openDevices: () => void;
  openAddContact: () => void;
}) {
  const [text, setText] = createSignal("");
  const [info, setInfo] = createSignal<LinkInfo | null>(null);
  const [note, setNote] = createSignal("");
  const [camera, setCamera] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");

  const check = async (t = text()) => {
    setError("");
    setInfo(null);
    if (!t.trim()) return;
    try {
      setInfo(await api.describeLink(t.trim()));
    } catch (err) {
      setError(errorText(err));
    }
  };

  const take = (t: string) => {
    setCamera(false);
    setText(t.trim());
    void check(t);
  };

  const fromPicture = async () => {
    setError("");
    const path = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "Pictures", extensions: ["png", "jpg", "jpeg"] }],
    });
    if (typeof path !== "string") return;
    try {
      take(await api.scanPicture(path));
    } catch (err) {
      setError(errorText(err));
    }
  };

  const sendRequest = async () => {
    setError("");
    setBusy(true);
    try {
      props.contactAdded(await api.addContact(text().trim(), note()));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const linkRelay = async () => {
    setError("");
    setBusy(true);
    try {
      props.openRelay((await api.relayAdminLink(text().trim())).relay_url);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <header>
        <div class="row">
          <button class="icon" aria-label="Back to chats" onClick={() => props.back()}>
            ←
          </button>
          <h2>Add from a link</h2>
        </div>
      </header>
      <div class="page">
        <p class="lead">Paste a Veasna link or scan its QR code. You'll see what it is before anything happens.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void check();
          }}
          aria-label="Paste a link"
        >
          <div class="field">
            <label for="add-link">Link</label>
            <textarea
              id="add-link"
              rows={3}
              spellcheck={false}
              autocomplete="off"
              value={text()}
              onInput={(e) => {
                setText(e.currentTarget.value);
                setInfo(null);
              }}
              onPaste={(e) => {
                const t = e.clipboardData?.getData("text") ?? "";
                if (t.trim()) {
                  e.preventDefault();
                  setText(t.trim());
                  void check(t);
                }
              }}
              aria-describedby="add-link-hint"
            />
            <p id="add-link-hint" class="hint">
              Contact links, relay admin invites and new-device links work here. To pair with an 8-digit code, use Add a contact.
            </p>
          </div>
          <div class="row">
            <button class="primary" type="submit" disabled={!text().trim()}>
              Check link
            </button>
            <button type="button" onClick={() => setCamera(true)}>
              Scan a QR code
            </button>
            <button type="button" onClick={fromPicture}>
              QR code from a picture
            </button>
          </div>
        </form>
        <Show when={camera()}>
          <CameraScanner found={take} failed={(why) => (setCamera(false), setError(why))} cancel={() => setCamera(false)} />
        </Show>

        <Show when={info()}>
          {(i) => (
            <section class="section" aria-live="polite" aria-labelledby="link-what">
              <Switch>
                <Match when={i().kind === "contact"}>
                  <h3 id="link-what">Contact: {i().name || "no name given"}</h3>
                  <p class="hint">
                    Identity <span class="mono">{i().fingerprint}</span>. Compare it with what they see, to be sure it's them.
                  </p>
                  <Switch>
                    <Match when={i().is_self}>
                      <p>This is your own link.</p>
                    </Match>
                    <Match when={i().known}>
                      <p>They're already in your contacts.</p>
                    </Match>
                    <Match when={true}>
                      <div class="field">
                        <label for="add-note">A note with your request (optional)</label>
                        <input id="add-note" type="text" maxLength={200} value={note()} onInput={(e) => setNote(e.currentTarget.value)} />
                      </div>
                      <button class="primary" disabled={busy()} onClick={sendRequest}>
                        {busy() ? "Sending…" : "Send contact request"}
                      </button>
                    </Match>
                  </Switch>
                </Match>
                <Match when={i().kind === "relay_admin"}>
                  <h3 id="link-what">Admin invite for the relay {i().name}</h3>
                  <p class="hint">
                    You'll see this relay's stats and who uses how much of its mail space, never what messages say. Your other
                    devices get access too, each with its own key.
                  </p>
                  <Show
                    when={!i().known}
                    fallback={
                      <>
                        <p>This relay is already linked.</p>
                        <button class="primary" onClick={() => props.openRelay(i().target)}>
                          Open it
                        </button>
                      </>
                    }
                  >
                    <button class="primary" disabled={busy()} onClick={linkRelay}>
                      {busy() ? "Linking…" : "Link this relay"}
                    </button>
                  </Show>
                </Match>
                <Match when={i().kind === "device_link"}>
                  <h3 id="link-what">A new device asking to join your account</h3>
                  <p class="hint">Link it from Settings, Your devices, where you'll compare four emoji first.</p>
                  <button class="primary" onClick={() => props.openDevices()}>
                    Open Your devices
                  </button>
                </Match>
                <Match when={i().kind === "invalid"}>
                  <h3 id="link-what">This link can't be used</h3>
                  <p>{i().error}</p>
                </Match>
                <Match when={i().kind === "unknown"}>
                  <h3 id="link-what">Not a Veasna link</h3>
                  <p>
                    This isn't a link Veasna Lite reads. If you have a pairing code,{" "}
                    <button class="link" onClick={() => props.openAddContact()}>
                      add a contact with it
                    </button>
                    .
                  </p>
                </Match>
              </Switch>
            </section>
          )}
        </Show>
        <Show when={error()}>
          <p class="error" role="alert">
            {error()}
          </p>
        </Show>
      </div>
    </>
  );
}

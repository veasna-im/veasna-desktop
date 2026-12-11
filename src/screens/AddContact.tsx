// Add a contact: pair with an 8-digit code, scan a QR code, or swap contact links.
import { createResource, createSignal, For, Match, onCleanup, onMount, Show, Switch } from "solid-js";
import { open } from "@tauri-apps/plugin-dialog";
import { api, errorText } from "../api";
import { codeComplete, contactLinkIn, countdown, formatCode } from "../lib/code";
import { CameraScanner } from "./CameraScanner";

type Tab = "code" | "qr" | "link";
const TABS: { id: Tab; label: string }[] = [
  { id: "code", label: "Pairing code" },
  { id: "qr", label: "QR code" },
  { id: "link", label: "Contact link" },
];

export function AddContact(props: { back: () => void; added: (root: string) => void }) {
  const [tab, setTab] = createSignal<Tab>("code");
  // A link found in a scanned QR code waits on the Contact link tab.
  const [scanned, setScanned] = createSignal("");

  const onKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.id === tab());
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % TABS.length;
    if (e.key === "ArrowLeft") next = (i + TABS.length - 1) % TABS.length;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = TABS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    setTab(TABS[next].id);
    document.getElementById(`tab-${TABS[next].id}`)?.focus();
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
        <p class="lead">Pick the way that suits you. You become contacts once you both agree.</p>
        <div class="tabs" role="tablist" aria-label="Ways to add a contact" onKeyDown={onKey}>
          <For each={TABS}>
            {(t) => (
              <button
                id={`tab-${t.id}`}
                role="tab"
                aria-selected={tab() === t.id}
                aria-controls={`panel-${t.id}`}
                tabIndex={tab() === t.id ? 0 : -1}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            )}
          </For>
        </div>
        <section class="tab-panel" id={`panel-${tab()}`} role="tabpanel" aria-labelledby={`tab-${tab()}`}>
          <Switch>
            <Match when={tab() === "code"}>
              <PairingPanel added={props.added} />
            </Match>
            <Match when={tab() === "qr"}>
              <QrPanel
                found={(link) => {
                  setScanned(link);
                  setTab("link");
                }}
              />
            </Match>
            <Match when={tab() === "link"}>
              <LinkPanel initial={scanned()} added={props.added} />
            </Match>
          </Switch>
        </section>
      </div>
    </>
  );
}

/** Show a code for the other device to type, or type the code it shows. */
function PairingPanel(props: { added: (root: string) => void }) {
  const [shown, setShown] = createSignal<{ code: string; until: number } | null>(null);
  const [now, setNow] = createSignal(Date.now());
  const [typed, setTyped] = createSignal("");
  const [busy, setBusy] = createSignal<"" | "show" | "join">("");
  const [error, setError] = createSignal("");

  const timer = setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => {
    clearInterval(timer);
    if (shown()) void api.pairCancel();
  });
  onMount(async () => {
    // eslint-disable-next-line solid/reactivity -- an event handler: it reads props when it runs
    const stopEvents = await api.onEvent((e) => {
      if (e.kind === "paired" && shown()) {
        setShown(null);
        props.added(e.contact_hex);
      }
      if (e.kind === "pair_failed") setShown(null);
    });
    const stopErrors = await api.onPairError((why) => setError(why));
    onCleanup(() => {
      stopEvents();
      stopErrors();
    });
  });

  const show = async () => {
    setError("");
    setBusy("show");
    try {
      const code = await api.pairShow();
      setShown({ code, until: Date.now() + 180_000 });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  };

  const cancel = async () => {
    setShown(null);
    await api.pairCancel();
  };

  const join = async (e: Event) => {
    e.preventDefault();
    const code = typed();
    setError("");
    setBusy("join");
    try {
      props.added(await api.pairJoin(code));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  };

  return (
    <>
      <p class="muted">For someone next to you or on the phone. One of you shows a code, the other types it.</p>
      <div class="options">
        <div class="option">
          <h3>Show a code</h3>
          <Show
            when={shown()}
            fallback={
              <>
                <p class="hint">The other person types it on their device.</p>
                <button class="primary" onClick={show} disabled={busy() !== ""}>
                  {busy() === "show" ? "Making a code…" : "Show a code"}
                </button>
              </>
            }
          >
            {(s) => (
              <>
                <p class="code" aria-label={`Pairing code ${s().code.split("").join(" ")}`}>
                  {s().code}
                </p>
                <p class="hint" aria-live="polite">
                  {s().until > now()
                    ? `Waiting for the other device. The code works for ${countdown(Math.min(180_000, s().until - now()))}.`
                    : "The code expired."}
                </p>
                <button onClick={cancel}>{s().until > now() ? "Cancel" : "Close"}</button>
              </>
            )}
          </Show>
        </div>
        <form class="option" onSubmit={join}>
          <h3>
            <label for="pair-code">Type their code</label>
          </h3>
          <input
            id="pair-code"
            class="code-input"
            type="text"
            inputMode="numeric"
            autocomplete="off"
            placeholder="000 00000"
            value={typed()}
            onInput={(e) => setTyped(formatCode(e.currentTarget.value))}
            aria-describedby="pair-code-hint"
            disabled={busy() === "join"}
          />
          <p id="pair-code-hint" class="hint">
            8 digits, from the other device.
          </p>
          <button class="primary" type="submit" disabled={!codeComplete(typed()) || busy() !== ""}>
            {busy() === "join" ? "Pairing…" : "Pair"}
          </button>
        </form>
      </div>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
    </>
  );
}

/** My QR code to be scanned, and scanning theirs with the camera or from a picture. */
function QrPanel(props: { found: (link: string) => void }) {
  const [qr] = createResource(api.myQr);
  const [camera, setCamera] = createSignal(false);
  const [error, setError] = createSignal("");

  const take = (text: string) => {
    const link = contactLinkIn(text);
    if (link) props.found(link);
    else setError("That QR code isn't a Veasna contact link.");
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

  const startCamera = () => {
    setError("");
    setCamera(true);
  };

  return (
    <>
      <div class="options">
        <div class="option center">
          <h3>Your QR code</h3>
          <Show when={qr()} fallback={<p class="muted">{qr.error ? errorText(qr.error) : "Making your code…"}</p>}>
            {(src) => <img class="qr" src={src()} alt="QR code of your contact link" />}
          </Show>
          <p class="hint">Let them scan this with their device.</p>
        </div>
        <div class="option">
          <h3>Scan their code</h3>
          <Show
            when={camera()}
            fallback={
              <>
                <p class="hint">Hold their QR code up to your camera, or pick a screenshot of it.</p>
                <div class="button-stack">
                  <button class="primary" onClick={startCamera}>
                    Use the camera
                  </button>
                  <button onClick={fromPicture}>Pick a picture</button>
                </div>
              </>
            }
          >
            <CameraScanner
              found={(text) => {
                setCamera(false);
                take(text);
              }}
              failed={(why) => {
                setCamera(false);
                setError(why);
              }}
              cancel={() => setCamera(false)}
            />
          </Show>
        </div>
      </div>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
    </>
  );
}

/** Paste their link (or the one a QR code held) and send a request, or share mine. */
function LinkPanel(props: { initial: string; added: (root: string) => void }) {
  const [mine] = createResource(api.myLink);
  const [link, setLink] = createSignal(props.initial);
  const [note, setNote] = createSignal("");
  const [error, setError] = createSignal("");
  const [copied, setCopied] = createSignal(false);
  let noteField: HTMLInputElement | undefined;
  onMount(() => {
    if (props.initial) noteField?.focus();
  });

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
      <Show when={props.initial}>
        <p class="notice" role="status">
          Found a contact link in the QR code. Add a note if you like, then send your request.
        </p>
      </Show>
      <form onSubmit={add} aria-label="Add someone with their link">
        <div class="field">
          <label for="link">Paste the link they sent you</label>
          <textarea id="link" rows={3} spellcheck={false} value={link()} onInput={(e) => setLink(e.currentTarget.value)} />
        </div>
        <div class="field">
          <label for="note">A note with your request (optional)</label>
          <input
            id="note"
            ref={noteField}
            type="text"
            maxLength={200}
            value={note()}
            onInput={(e) => setNote(e.currentTarget.value)}
            aria-describedby="note-hint"
          />
          <p id="note-hint" class="hint">
            For example: "Hi, it's Dara from the office."
          </p>
        </div>
        <Show when={error()}>
          <p class="error" role="alert">
            {error()}
          </p>
        </Show>
        <div class="form-actions end">
          <button class="primary" type="submit" disabled={!link().trim()}>
            Send request
          </button>
        </div>
      </form>
      <hr class="divider" />
      <section aria-labelledby="mine-title">
        <h3 id="mine-title">Your link</h3>
        <p class="hint">Send this to someone so they can add you. It's safe to share: it holds no secrets.</p>
        <Show when={mine()} fallback={<p class="muted">{mine.error ? errorText(mine.error) : "Making your link…"}</p>}>
          <p class="mono link-box">{mine()}</p>
          <div class="row">
            <button onClick={copy}>Copy link</button>
            <span aria-live="polite" class="muted">
              {copied() ? "Copied." : ""}
            </span>
          </div>
        </Show>
      </section>
    </>
  );
}

// Own devices: linking this computer to an account another device has, and, on a device that
// has the account, the list of its devices and linking a new one (PROTOCOL §8).
import { createResource, createSignal, For, Match, onCleanup, onMount, Show, Switch } from "solid-js";
import { open } from "@tauri-apps/plugin-dialog";
import { api, errorText, type LinkAsk, type LinkCheck, type LinkShow, type OwnDevice } from "../api";
import { codeComplete, countdown, formatCode } from "../lib/code";
import { CameraScanner } from "./CameraScanner";

/** The 4 pictures both devices show, each with its name, so anyone can compare them aloud. */
export function CheckPictures(props: { check: LinkCheck }) {
  return (
    <ol class="link-check" aria-label={`The 4 pictures, in order: ${props.check.names.join(", ")}`}>
      <For each={props.check.emoji}>
        {(e, i) => (
          <li>
            <span class="emoji" aria-hidden="true">
              {e}
            </span>
            <span class="name">{props.check.names[i()]}</span>
          </li>
        )}
      </For>
    </ol>
  );
}

/** A code typed or scanned on the device that has the account: 8 digits or a veasna://link/. */
function linkCodeOf(typed: string): string {
  const t = typed.trim();
  return /^veasna:\/\/link\//i.test(t) ? t : formatCode(t);
}

function linkCodeReady(typed: string): boolean {
  const t = typed.trim();
  return /^veasna:\/\/link\/\S{40,}$/i.test(t) || codeComplete(t);
}

/** On a computer with no account: show a code, the other device approves, then it's ours. */
export function LinkThisComputer(props: { back: () => void; done: () => void }) {
  const [shown, setShown] = createSignal<(LinkShow & { until: number; qr: boolean }) | null>(null);
  const [check, setCheck] = createSignal<LinkCheck | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [now, setNow] = createSignal(Date.now());

  const timer = setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => {
    clearInterval(timer);
    if (shown()) void api.linkNewCancel();
  });
  onMount(async () => {
    // eslint-disable-next-line solid/reactivity -- an event handler: it reads props when it runs
    const stop = await api.onLink((e) => {
      if (e.kind === "check" && e.check) setCheck(e.check);
      if (e.kind === "linked") {
        setShown(null);
        props.done();
      }
      if (e.kind === "failed") {
        setShown(null);
        setCheck(null);
        setError(e.error || "Linking didn't work. Try again.");
      }
    });
    onCleanup(stop);
  });

  const start = async (qr: boolean) => {
    setError("");
    setCheck(null);
    setBusy(true);
    try {
      if (shown()) await api.linkNewCancel();
      const s = await api.linkNewShow(qr);
      setShown({ ...s, qr, until: Date.now() + 180_000 });
    } catch (err) {
      setShown(null);
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setShown(null);
    setCheck(null);
    await api.linkNewCancel();
  };

  return (
    <section aria-labelledby="link-title">
      <h1 id="link-title">Link to your account</h1>
      <Switch>
        <Match when={check()}>
          {(c) => (
            <>
              <p class="lead">Your other device shows 4 pictures too. Check that they are the same, in the same order:</p>
              <CheckPictures check={c()} />
              <p class="notice" aria-live="polite">
                If they match, approve on your other device. Your account then opens here.
              </p>
              <div class="form-actions">
                <button type="button" onClick={cancel}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </Match>
        <Match when={shown()}>
          {(s) => (
            <>
              <ol class="steps">
                <li>On a device that has your account, open Settings, then Your devices.</li>
                <li>Choose Link a new device.</li>
                <li>{s().qr ? "Scan this QR code with it:" : "Type this code there:"}</li>
              </ol>
              <div class="link-code">
                <Show
                  when={s().qr_svg}
                  fallback={
                    <p class="code" aria-label={`Code ${s().code.split("").join(" ")}`}>
                      {s().code}
                    </p>
                  }
                >
                  {(src) => <img class="qr" src={src()} alt="QR code to link this computer" />}
                </Show>
              </div>
              <p class="hint" aria-live="polite">
                {s().until > now()
                  ? `Waiting for your other device. The code works for ${countdown(Math.min(180_000, s().until - now()))}.`
                  : "The code expired. Make a new one."}
              </p>
              <div class="form-actions">
                <button type="button" onClick={cancel}>
                  Cancel
                </button>
                <button type="button" onClick={() => start(!s().qr)} disabled={busy()}>
                  {s().qr ? "Show digits instead" : "Show a QR code instead"}
                </button>
              </div>
            </>
          )}
        </Match>
        <Match when={true}>
          <p class="lead">
            Use this when your account is already on another computer. It shows a code; your other device approves, and
            your contacts and chats come over from it.
          </p>
          <p class="hint">Your other device needs to be on and online while you do this.</p>
          <div class="button-stack">
            <button class="primary large" onClick={() => start(false)} disabled={busy()}>
              {busy() ? "Making a code…" : "Show a code"}
            </button>
            <button class="large" onClick={() => start(true)} disabled={busy()}>
              Show a QR code
            </button>
          </div>
          <div class="form-actions">
            <button type="button" onClick={() => props.back()}>
              Back
            </button>
          </div>
        </Match>
      </Switch>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
    </section>
  );
}

function since(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

const KINDS = { android: "Android phone or tablet", ios: "iPhone or iPad", computer: "Computer", "": "Another device" };

function nameOf(d: OwnDevice): string {
  return d.this ? "This computer" : d.name || KINDS[d.kind];
}

/** What tells one device from another: when it joined and when it was last heard from. */
function about(d: OwnDevice): string {
  if (d.this) return `Joined ${since(d.since_ms)}`;
  const seen = d.seen_ms > 0 ? new Date(d.seen_ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
  return `Joined ${since(d.since_ms)} · ${seen ? `last heard from ${seen}` : "not heard from yet"}`;
}

/** Settings → Your devices: the list, and linking a new one. */
export function DevicesSection(props: { tick: number }) {
  const [devices, { refetch }] = createResource(() => props.tick, () => api.ownDevices());
  const [step, setStep] = createSignal<"list" | "type" | "ask" | "done">("list");
  const [typed, setTyped] = createSignal("");
  const [ask, setAsk] = createSignal<LinkAsk | null>(null);
  const [camera, setCamera] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");

  onCleanup(() => {
    if (step() === "ask") void api.linkDecline();
  });

  const [removing, setRemoving] = createSignal<OwnDevice | null>(null);
  const [removed, setRemoved] = createSignal("");


  const remove = async (d: OwnDevice) => {
    setError("");
    setBusy(true);
    try {
      const open = await api.removeDevice(d.id);
      setRemoved(
        `${nameOf(d)} is removed.` +
          (open.length > 0
            ? ` Only an admin can change the key of ${open.join(", ")}. Ask one to rename the group: that makes a new key.`
            : ""),
      );
      setRemoving(null);
      void refetch();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const join = async (code: string) => {
    setError("");
    setBusy(true);
    try {
      setAsk(await api.linkJoin(code));
      setStep("ask");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const scanned = (text: string) => {
    const t = text.trim();
    if (/^veasna:\/\/link\//i.test(t)) void join(t);
    else setError("That QR code isn't a link code. On the new device, choose Link to your account.");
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
      scanned(await api.scanPicture(path));
    } catch (err) {
      setError(errorText(err));
    }
  };

  const approve = async () => {
    setError("");
    setBusy(true);
    try {
      await api.linkApprove();
      setStep("done");
    } catch (err) {
      setError(errorText(err));
      setStep("list");
    } finally {
      setBusy(false);
    }
  };

  const decline = async () => {
    await api.linkDecline();
    setAsk(null);
    setStep("list");
  };

  const reset = () => {
    setError("");
    setTyped("");
    setAsk(null);
    setCamera(false);
    setStep("list");
  };

  return (
    <section class="section" aria-labelledby="devices-title">
      <h3 id="devices-title">Your devices</h3>
      <Show when={devices()} fallback={<p class="muted">{devices.error ? errorText(devices.error) : "Loading…"}</p>}>
        {(list) => (
          <ul class="device-list">
            <For each={list()}>
              {(d) => (
                <li>
                  <span class="device-name">{nameOf(d)}</span>
                  <span class="muted">{about(d)}</span>
                  <Show when={!d.this && removing()?.id !== d.id}>
                    <button
                      type="button"
                      disabled={busy()}
                      aria-label={`Remove ${nameOf(d)}, ${about(d)}`}
                      onClick={() => {
                        setRemoved("");
                        setRemoving(d);
                      }}
                    >
                      Remove
                    </button>
                  </Show>
                  <Show when={removing()?.id === d.id}>
                    <div class="warning" role="alert">
                      <p>
                        <strong>Remove this device?</strong> Your contacts, groups and other devices stop writing to it,
                        and Veasna Lite closes on it when it is next online. Messages already on it stay there.
                      </p>
                      <p>
                        If someone may have used it unlocked, removing isn't enough: they could add it again. Then make a
                        new account and tell your contacts.
                      </p>
                      <div class="row wrap">
                        <button type="button" class="danger" disabled={busy()} onClick={() => void remove(d)}>
                          {busy() ? "Removing…" : "Remove device"}
                        </button>
                        <button type="button" disabled={busy()} onClick={() => setRemoving(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  </Show>
                </li>
              )}
            </For>
          </ul>
        )}
      </Show>
      <p role="status">{removed()}</p>
      <p class="hint">Messages, contacts and chats stay the same on all of them.</p>

      <Switch>
        <Match when={step() === "list"}>
          <button onClick={() => setStep("type")}>Link a new device</button>
        </Match>
        <Match when={step() === "type"}>
          <div class="link-panel">
            <p>
              On the new computer, open Veasna Lite and choose <strong>Link to an account I have</strong>. Then type its
              code here, or scan its QR code.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void join(typed());
              }}
            >
              <div class="field">
                <label for="link-code">Its code</label>
                <input
                  id="link-code"
                  class="code-input"
                  type="text"
                  autocomplete="off"
                  spellcheck={false}
                  placeholder="000 00000"
                  value={typed()}
                  onInput={(e) => setTyped(linkCodeOf(e.currentTarget.value))}
                  aria-describedby="link-code-hint"
                  disabled={busy()}
                />
                <p id="link-code-hint" class="hint">
                  8 digits, shown on the new computer.
                </p>
              </div>
              <Show when={camera()}>
                <CameraScanner
                  found={(text) => {
                    setCamera(false);
                    scanned(text);
                  }}
                  failed={(why) => {
                    setCamera(false);
                    setError(why);
                  }}
                  cancel={() => setCamera(false)}
                />
              </Show>
              <div class="form-actions">
                <button type="button" onClick={reset}>
                  Cancel
                </button>
                <Show when={!camera()}>
                  <button type="button" onClick={() => setCamera(true)} disabled={busy()}>
                    Scan a QR code
                  </button>
                  <button type="button" onClick={fromPicture} disabled={busy()}>
                    Pick a picture
                  </button>
                </Show>
                <button class="primary" type="submit" disabled={!linkCodeReady(typed()) || busy()}>
                  {busy() ? "Connecting…" : "Continue"}
                </button>
              </div>
            </form>
          </div>
        </Match>
        <Match when={step() === "ask" && ask()}>
          {(a) => (
            <div class="link-panel" role="group" aria-labelledby="link-ask-title">
              <h4 id="link-ask-title">{a().device_name} wants to join your account</h4>
              <p>Does the new computer show these 4 pictures, in this order?</p>
              <CheckPictures check={a().check} />
              <div class="warning">
                <p>
                  It gets your whole account: your contacts, your chats and the right to write as you. Only approve a device
                  that is yours and in front of you.
                </p>
              </div>
              <div class="form-actions">
                <button type="button" onClick={decline} disabled={busy()}>
                  No, they're different
                </button>
                <button class="primary" type="button" onClick={approve} disabled={busy()}>
                  {busy() ? "Linking…" : "Yes, link it"}
                </button>
              </div>
            </div>
          )}
        </Match>
        <Match when={step() === "done"}>
          <p class="notice" role="status">
            Linked. Your contacts and chats are now copying to the new computer.
          </p>
          <button onClick={reset}>Done</button>
        </Match>
      </Switch>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
    </section>
  );
}

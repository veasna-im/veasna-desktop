// Picks the screen: welcome when there is no account, the main window once it is open.
import { createResource, createSignal, For, Match, onCleanup, onMount, Show, Switch } from "solid-js";
import { api, errorText } from "./api";
import { Onboarding } from "./screens/Onboarding";
import { Main } from "./screens/Main";

export function App() {
  const [status, { refetch }] = createResource(async () => {
    const s = await api.status();
    if (s.account && !s.open && !s.removed) {
      try {
        await api.openAccount();
      } catch (e) {
        const after = await api.status();
        if (after.removed) return after;
        throw e;
      }
      return api.status();
    }
    return s;
  });
  onMount(async () => {
    const stop = await api.onEvent((e) => {
      if (e.kind === "removed") void refetch();
    });
    onCleanup(stop);
  });

  return (
    <Switch fallback={<p class="empty muted">Opening Veasna Lite…</p>}>
      <Match when={status.error}>
        <main class="onboarding">
          <div class="card" role="alert">
            <h1>Veasna Lite couldn't open your account</h1>
            <p>{errorText(status.error)}</p>
            <button class="primary" onClick={() => refetch()}>
              Try again
            </button>
            <OtherAccounts opened={() => refetch()} />
          </div>
        </main>
      </Match>
      <Match when={status()?.removed}>
        <Removed done={() => refetch()} />
      </Match>
      <Match when={status()}>
        {(s) => (
          // Keyed on the account: another account starts a fresh window, a refresh of the same one doesn't.
          <Show when={s().open && s().fingerprint} keyed fallback={<Onboarding done={() => refetch()} />}>
            <Main status={s()} refreshStatus={() => refetch()} />
          </Show>
        )}
      </Match>
    </Switch>
  );
}

/** Another device removed this computer from the account (PROTOCOL §4.7.1). Nothing is erased by itself. */
function Removed(props: { done: () => void }) {
  const [asking, setAsking] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const erase = async () => {
    setError("");
    setBusy(true);
    try {
      await api.signOut();
      props.done();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <main class="onboarding">
      <div class="card">
        <h1 role="alert">This computer was removed from your account</h1>
        <p>Another of your devices removed it. No new messages arrive here, and the chats on it stay closed.</p>
        <p>If that wasn't you, someone else may have your 24 words. Make a new account and tell your contacts.</p>
        <Show
          when={asking()}
          fallback={
            <button class="danger" onClick={() => setAsking(true)}>
              Erase the account from this computer
            </button>
          }
        >
          <div class="warning" role="alert">
            <p>This erases its messages, contacts and files from this computer. It can't be undone.</p>
            <div class="row wrap">
              <button class="danger" disabled={busy()} onClick={() => void erase()}>
                {busy() ? "Erasing…" : "Yes, erase"}
              </button>
              <button disabled={busy()} onClick={() => setAsking(false)}>
                Cancel
              </button>
            </div>
          </div>
        </Show>
        <Show when={error()}>
          <p class="error" role="alert">
            {error()}
          </p>
        </Show>
        <OtherAccounts opened={() => props.done()} />
      </div>
    </main>
  );
}

/** When the current account can't be opened: the other accounts on this computer still can. */
function OtherAccounts(props: { opened: () => void }) {
  const [profiles] = createResource(() => api.listProfiles().catch(() => []));
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const others = () => (profiles() ?? []).filter((p) => !p.active);
  const switchTo = async (id: string) => {
    setError("");
    setBusy(true);
    try {
      await api.switchProfile(id);
      props.opened();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Show when={others().length > 0}>
      <h2>Other accounts on this computer</h2>
      <div class="row wrap">
        <For each={others()}>
          {(p) => (
            <button type="button" disabled={busy()} onClick={() => void switchTo(p.id)}>
              Open {p.name || "unnamed account"}
            </button>
          )}
        </For>
      </div>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
    </Show>
  );
}

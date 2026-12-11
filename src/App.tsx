// Picks the screen: welcome when there is no account, the main window once it is open.
import { createResource, Match, Show, Switch } from "solid-js";
import { api, errorText } from "./api";
import { Onboarding } from "./screens/Onboarding";
import { Main } from "./screens/Main";

export function App() {
  const [status, { refetch }] = createResource(async () => {
    const s = await api.status();
    if (s.account && !s.open) {
      await api.openAccount();
      return api.status();
    }
    return s;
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
          </div>
        </main>
      </Match>
      <Match when={status()}>
        {(s) => (
          <Show when={s().open} fallback={<Onboarding done={() => refetch()} />}>
            <Main status={s()} refreshStatus={() => refetch()} />
          </Show>
        )}
      </Match>
    </Switch>
  );
}

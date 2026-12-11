// The connection status at the foot of the contact list: a dot and a few words; more on click.
import { createResource, createSignal, onCleanup, Show } from "solid-js";
import { api } from "../api";
import { describe } from "../lib/connection";

export function ConnectionStatus(props: { tick: number; openSettings: () => void }) {
  const [settings] = createResource(api.getSettings);
  // Refreshed every 5 seconds and whenever something arrives (tick).
  const [conn, { refetch }] = createResource(() => props.tick, () => api.connection());
  const timer = setInterval(() => refetch(), 5000);
  onCleanup(() => clearInterval(timer));
  const [open, setOpen] = createSignal(false);
  const text = () => describe(conn.latest, settings.latest?.lan ?? true);

  return (
    <div class="conn">
      <button
        class="conn-line"
        aria-expanded={open()}
        aria-controls="conn-details"
        onClick={() => setOpen(!open())}
      >
        <span class={`dot ${text().level}`} aria-hidden="true" />
        <span class="visually-hidden">Connection: </span>
        <span>{text().short}</span>
      </button>
      <Show when={open()}>
        <div id="conn-details" class="conn-details" role="region" aria-label="Connection details">
          <p>{text().long}</p>
          <button class="link" onClick={() => props.openSettings()}>
            Connection settings
          </button>
        </div>
      </Show>
      <span class="visually-hidden" aria-live="polite">
        {text().level === "off" ? "You are offline." : ""}
      </span>
    </div>
  );
}

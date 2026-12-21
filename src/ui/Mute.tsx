// The chat header's bell: mute a chat's notifications for a while, or unmute it (PROTOCOL §7.1.2).
import { createSignal, For, onCleanup, Show } from "solid-js";
import { api, errorText } from "../api";
import { MUTE_CHOICES, isMuted, muteUntil, mutedLabel } from "../lib/mute";

export function MuteButton(props: { root: string; until: number; changed: () => void }) {
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal("");
  let button: HTMLButtonElement | undefined;
  let menu: HTMLDivElement | undefined;

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (!open()) return;
    const items = [...(menu?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = (at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
      items[next]?.focus();
    }
  };
  const onDown = (e: MouseEvent) => {
    if (open() && !menu?.contains(e.target as Node) && !button?.contains(e.target as Node)) close(false);
  };
  document.addEventListener("keydown", onKey);
  document.addEventListener("mousedown", onDown);
  onCleanup(() => {
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("mousedown", onDown);
  });

  const choose = async (until: number | null) => {
    close(true);
    setError("");
    try {
      await api.setMute(props.root, until);
      props.changed();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const muted = () => isMuted(props.until);
  return (
    <div class="mute">
      <button
        ref={button}
        aria-haspopup="menu"
        aria-expanded={open()}
        title={muted() ? mutedLabel(props.until) : "Mute notifications"}
        onClick={() => {
          setOpen(!open());
          if (open()) queueMicrotask(() => menu?.querySelector("button")?.focus());
        }}
      >
        {muted() ? "🔕 Muted" : "🔔 Mute"}
      </button>
      <Show when={open()}>
        <div ref={menu} class="mute-menu" role="menu" aria-label={muted() ? "Notifications muted" : "Mute notifications"}>
          <Show
            when={muted()}
            fallback={
              <For each={MUTE_CHOICES}>
                {(c) => (
                  <button role="menuitem" onClick={() => void choose(muteUntil(c.ms))}>
                    {c.label}
                  </button>
                )}
              </For>
            }
          >
            <p class="hint">{mutedLabel(props.until)}</p>
            <button role="menuitem" onClick={() => void choose(null)}>
              🔔 Unmute
            </button>
          </Show>
        </div>
      </Show>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
    </div>
  );
}

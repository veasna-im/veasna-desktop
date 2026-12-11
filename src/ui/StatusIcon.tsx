// The status of an outgoing message, drawn as a vector icon (never a font glyph), so it looks the
// same everywhere: one check = sent, a check on a line = delivered, two checks = read.
import { Match, Switch } from "solid-js";

export type Tick = "sent" | "delivered" | "read";

export const TICK_WORDS: Record<Tick, string> = {
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
};

export function tickOf(m: { delivered: boolean; read: boolean }): Tick {
  return m.read ? "read" : m.delivered ? "delivered" : "sent";
}

export function StatusIcon(props: { state: Tick }) {
  return (
    <svg
      class="status-icon"
      classList={{ read: props.state === "read" }}
      width="18"
      height="12"
      viewBox="0 0 18 12"
      role="img"
      aria-label={TICK_WORDS[props.state]}
    >
      <title>{TICK_WORDS[props.state]}</title>
      <g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <Switch>
          <Match when={props.state === "sent"}>
            <path d="M5.75 6.5 L9 9.75 L15.25 2.25" />
          </Match>
          <Match when={props.state === "delivered"}>
            <path d="M5.75 5.5 L9 8.75 L15.25 1.25" />
            <path d="M4 11 H16" stroke-width="1.2" />
          </Match>
          <Match when={props.state === "read"}>
            <path d="M1.5 6.5 L4.75 9.75 L11 2.25" />
            <path d="M8 8.75 L9 9.75 L15.25 2.25" />
          </Match>
        </Switch>
      </g>
    </svg>
  );
}

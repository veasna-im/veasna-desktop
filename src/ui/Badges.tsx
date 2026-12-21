// Honour badges after a name (PROTOCOL §2.6): the check first, then Tester, Supporter,
// Contributor and Early User. Every icon says what it is in words (title and label), never by colour alone.
import { For, Match, Show, Switch } from "solid-js";
import { badgesOf, type BadgeKind } from "../lib/badges";

/** A 16-point seal around (8, 8). */
const SEAL = Array.from({ length: 32 }, (_, i) => {
  const r = i % 2 === 0 ? 7.8 : 6.6;
  const a = (Math.PI * i) / 16 - Math.PI / 2;
  return `${(8 + r * Math.cos(a)).toFixed(2)},${(8 + r * Math.sin(a)).toFixed(2)}`;
}).join(" ");

function Icon(props: { kind: BadgeKind; label: string }) {
  return (
    <svg class={`badge ${props.kind}`} width="16" height="16" viewBox="0 0 16 16" role="img" aria-label={props.label}>
      <title>{props.label}</title>
      <Switch>
        <Match when={props.kind === "official" || props.kind === "verified" || props.kind === "supporter"}>
          <polygon points={SEAL} class="fill" />
          <Show
            when={props.kind === "supporter"}
            fallback={
              <path d="M4.9 8.2 L7.1 10.3 L11.2 5.7" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
            }
          >
            <path d="M8 11.2 C5.2 9.3 4.4 8.1 4.4 6.9 C4.4 5.8 5.2 5 6.2 5 C7 5 7.6 5.5 8 6.1 C8.4 5.5 9 5 9.8 5 C10.8 5 11.6 5.8 11.6 6.9 C11.6 8.1 10.8 9.3 8 11.2 Z" fill="#fff" />
          </Show>
        </Match>
        <Match when={props.kind === "tester"}>
          <circle cx="8" cy="8" r="7.4" class="fill" />
          <circle cx="8" cy="8" r="6.2" fill="none" stroke="#fff" stroke-width="0.8" />
          <path d="M8.9 3.6 L5.6 8.6 H7.8 L7.1 12.4 L10.4 7.4 H8.2 Z" fill="#fff" />
        </Match>
        <Match when={props.kind === "contributor"}>
          <circle cx="8" cy="8" r="7.4" class="fill" />
          <circle cx="8" cy="8" r="6.2" fill="none" stroke="#fff" stroke-width="0.8" />
          <path
            d="M6.1 5.7 L3.9 8 L6.1 10.3 M9.9 5.7 L12.1 8 L9.9 10.3 M8.7 5.2 L7.3 10.8"
            fill="none"
            stroke="#fff"
            stroke-width="1.2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </Match>
        <Match when={props.kind === "earlyUser"}>
          {/* A sunrise: the sun half over the horizon, with rays. */}
          <circle cx="8" cy="8" r="7.4" class="fill" />
          <circle cx="8" cy="8" r="6.2" fill="none" stroke="#fff" stroke-width="0.8" />
          <path d="M5.3 10 A2.7 2.7 0 0 1 10.7 10 Z" fill="#fff" />
          <path
            d="M4 11.1 H12 M8 4.6 V5.8 M5 5.9 L5.8 6.7 M11 5.9 L10.2 6.7 M3.8 8.4 H4.9 M11.1 8.4 H12.2"
            fill="none"
            stroke="#fff"
            stroke-width="1"
            stroke-linecap="round"
          />
        </Match>
      </Switch>
    </svg>
  );
}

export function Badges(props: { bits: number }) {
  return (
    <Show when={badgesOf(props.bits).length > 0}>
      <span class="badges">
        <For each={badgesOf(props.bits)}>{(b) => <Icon kind={b.kind} label={`${b.label}: ${b.explain}`} />}</For>
      </span>
    </Show>
  );
}

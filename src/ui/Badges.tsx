// Honour badges after a name (PROTOCOL §2.6): the check first, then Tester, Supporter,
// Contributor and Early Bird. Every icon says what it is in words (title and label), never by colour alone.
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
        <Match when={props.kind === "earlyBird"}>
          {/* An early bird: a white bird with the morning sun behind it (Nokor IM draws the same). */}
          <circle cx="8" cy="8" r="7.4" class="fill" />
          <circle cx="8" cy="8" r="6.2" fill="none" stroke="#fff" stroke-width="0.8" />
          <g transform="scale(0.6667)">
            <circle cx="7" cy="7.2" r="1.5" fill="#ffd27a" />
            <path d="M4.6 10.2 L8.3 11.4 C8.9 8.7 11 7.3 13.3 7.6 C14.7 6.6 16.6 7.3 16.9 8.9 L19.3 9.9 L17 10.7 C16.9 14.1 14.3 16.6 10.9 16.6 C8.9 16.6 7.4 15.5 7 13.9 Z" fill="#fff" />
            <circle cx="15.2" cy="9" r="0.8" class="fill" />
            <path d="M8.4 11.9 C10.6 10.7 13.5 11.1 14.4 12.5 C12.8 14.7 9.9 14.5 8.4 11.9 Z" class="fill" />
            <path d="M10.4 16.6V18.4M12.9 16.3V18.2" stroke="#fff" stroke-width="1.1" stroke-linecap="round" />
          </g>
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

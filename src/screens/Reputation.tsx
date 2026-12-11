// Reputation actions: endorsing a contact (on their profile) and your standing, endorsements and
// @@name (on yours). The relay decides; this only asks and shows the answer.
import { createEffect, createResource, createSignal, For, on, Show } from "solid-js";
import { api, errorText } from "../api";
import { messageTime } from "../lib/format";

/** On a contact's profile: endorse them, with an optional reason. */
export function EndorseSection(props: { root: string; name: string; tick: number }) {
  const [st, { refetch }] = createResource(() => props.root, (r) => api.endorseState(r));
  const [open, setOpen] = createSignal(false);
  const [reason, setReason] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [done, setDone] = createSignal("");
  createEffect(on(() => props.tick, () => refetch(), { defer: true }));
  const who = () => props.name || "this contact";

  const send = async (e: Event) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api.endorse(props.root, reason().trim());
      setDone(`You endorsed ${who()}. It adds to their reputation.`);
      setOpen(false);
      setReason("");
      refetch();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const fromDay = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "long" });

  return (
    <Show when={st() && st()!.state !== "not_contact"}>
      <section class="section" aria-labelledby="endorse-title">
        <h3 id="endorse-title">Endorse</h3>
        <p class="muted" aria-live="polite">
          {done() ||
            (() => {
              const s = st()!;
              switch (s.state) {
                case "done":
                  return `You endorsed ${who()}.`;
                case "too_soon":
                  return `You can endorse ${who()} from ${fromDay(s.from_ms)}, after 3 days as contacts.`;
                case "need_trusted":
                  return "Your endorsements count once you reach Trusted or have a badge.";
                default:
                  return `Endorse ${who()} if you know they're a real person. It adds to their reputation.`;
              }
            })()}
        </p>
        <Show when={st()!.state === "yes" && !done()}>
          <Show
            when={open()}
            fallback={<button onClick={() => setOpen(true)}>Endorse {props.name || "them"}…</button>}
          >
            <form onSubmit={send}>
              <div class="field">
                <label for="endorse-reason">Why (optional)</label>
                <input
                  id="endorse-reason"
                  type="text"
                  maxLength={80}
                  placeholder="For example: met at work"
                  value={reason()}
                  onInput={(e) => setReason(e.currentTarget.value)}
                  aria-describedby="endorse-hint"
                />
                <p class="hint" id="endorse-hint">
                  Up to 80 characters. {props.name || "They"} can see it.
                </p>
              </div>
              <div class="form-actions">
                <button type="button" onClick={() => setOpen(false)}>
                  Cancel
                </button>
                <button class="primary" type="submit" disabled={busy()}>
                  {busy() ? "Endorsing…" : "Endorse"}
                </button>
              </div>
            </form>
          </Show>
        </Show>
        <Show when={error()}>
          <p class="error" role="alert">
            {error()}
          </p>
        </Show>
      </section>
    </Show>
  );
}

/** On your own profile: standing from a relay, endorsements received, and your @@name. */
export function StandingSection(props: { tick: number; changed: () => void }) {
  const [standing, { refetch }] = createResource(() => api.repStanding());
  const [got, { refetch: refetchGot }] = createResource(() => api.endorsements());
  const [name, setName] = createSignal("");
  const [problem, setProblem] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [done, setDone] = createSignal("");
  createEffect(on(() => props.tick, () => refetchGot(), { defer: true }));

  createEffect(
    on(name, async (n) => {
      const s = standing();
      if (!n || !s) return setProblem("");
      const level = s.may_pick === "repick" ? Math.max(2, s.level) : s.level;
      setProblem(await api.nameProblem(n, level));
    }),
  );

  const pick = async (e: Event) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const n = await api.pickName(name());
      setDone(`You are @@${n} now. Your contacts get it the next time they're reachable.`);
      setName("");
      refetch();
      props.changed();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const left = () => {
    const s = standing();
    if (!s) return "";
    if (!s.can_endorse) return "You can endorse contacts once you reach Trusted.";
    return s.endorsements_left === null
      ? "You can endorse contacts you've known for 3 days or more."
      : `You can endorse ${s.endorsements_left} more ${s.endorsements_left === 1 ? "contact" : "contacts"} in these 30 days.`;
  };

  return (
    <>
      <section class="section" aria-labelledby="standing-title">
        <h3 id="standing-title">Endorsements</h3>
        <Show when={standing.error}>
          <p class="muted">{errorText(standing.error)}</p>
        </Show>
        <Show when={standing()}>
          <p class="muted">{left()}</p>
        </Show>
        <Show
          when={(got() ?? []).length > 0}
          fallback={<p class="muted">Nobody has endorsed you yet. Contacts can after 3 days.</p>}
        >
          <ul class="endorse-list">
            <For each={got()}>
              {(e) => (
                <li>
                  <strong>{e.name || "A contact"}</strong>
                  <Show when={e.reason}>
                    <span> · “{e.reason}”</span>
                  </Show>
                  <span class="muted"> · {messageTime(e.issued_ms)}</span>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </section>
      <Show when={standing()}>
        {(s) => (
          <form class="section" onSubmit={pick} aria-labelledby="name-title">
            <h3 id="name-title">Your @@name</h3>
            <Show when={s().name}>
              <p>
                You are <span class="mono">@@{s().name}</span>.
              </p>
            </Show>
            <Show
              when={s().may_pick}
              fallback={
                <p class="muted">
                  {s().level === 0
                    ? "You can pick your own @@name once you reach Trusted. Until then, contacts find you by your link or code."
                    : "You can change your @@name once at each new level."}
                </p>
              }
            >
              <div class="field">
                <label for="pick-name">{s().name ? "New @@name" : "Pick a @@name"}</label>
                <div class="prefixed">
                  <span class="mono" aria-hidden="true">
                    @@
                  </span>
                  <input
                    id="pick-name"
                    type="text"
                    class="mono"
                    maxLength={32}
                    autocomplete="off"
                    spellcheck={false}
                    value={name()}
                    onInput={(e) => setName(e.currentTarget.value.toLowerCase())}
                    aria-describedby="pick-hint"
                    aria-invalid={problem() !== ""}
                  />
                </div>
                <p class="hint" id="pick-hint" aria-live="polite">
                  {problem() ||
                    (s().level <= 1
                      ? "Small letters a–z, digits and _, at least 5 characters including a digit."
                      : "Small letters a–z, digits and _, at least 4 characters.")}
                </p>
              </div>
              <div class="form-actions end">
                <button class="primary" type="submit" disabled={busy() || !name() || problem() !== ""}>
                  {busy() ? "Asking…" : "Take this name"}
                </button>
              </div>
            </Show>
            <p aria-live="polite" class="muted">
              {done()}
            </p>
            <Show when={error()}>
              <p class="error" role="alert">
                {error()}
              </p>
            </Show>
          </form>
        )}
      </Show>
    </>
  );
}

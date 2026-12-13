// Relays you run (PROTOCOL §9.7): link one with the invite its host printed, then see its stats,
// who uses how much mail, its admins and log, and look after it. Relays never show what the mail
// says or who sent it.
import { createEffect, createResource, createSignal, For, on, Show, type JSX } from "solid-js";
import {
  api,
  errorText,
  type LinkedRelay,
  type MailUsage,
  type RelayAction,
  type RelaySample,
  type RelayStats,
} from "../api";
import { humanSize } from "../lib/format";
import { actionDone, ago, count, percentOf, refusalName, shortKey, sparkPoints, uptime, whoIs } from "../lib/relayAdmin";

function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Settings → Relays you run. */
export function RelaysSection(props: { open: (relay: string) => void }) {
  const [relays, { refetch }] = createResource(api.relayAdminRelays);
  const [link, setLink] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!link().trim()) return;
    setError("");
    setBusy(true);
    try {
      const r = await api.relayAdminLink(link().trim());
      setLink("");
      refetch();
      props.open(r.relay_url);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section class="section" aria-labelledby="relays-title">
      <h3 id="relays-title">Relays you run</h3>
      <p class="muted">
        If you run a Veasna relay, link it here to see how it is doing and who uses how much of its mail space. It never shows
        what messages say or who sent them.
      </p>
      <Show when={(relays() ?? []).length > 0}>
        <ul class="device-list">
          <For each={relays()}>
            {(r: LinkedRelay) => (
              <li>
                <span class="text">
                  <strong>{host(r.relay_url)}</strong>
                  <span class="muted"> {r.version ? `version ${r.version}` : ""}</span>
                </span>
                <button onClick={() => props.open(r.relay_url)} aria-label={`Open ${host(r.relay_url)}`}>
                  Open
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <form onSubmit={submit}>
        <label class="field">
          <span>Admin invite</span>
          <input
            type="text"
            value={link()}
            onInput={(e) => setLink(e.currentTarget.value)}
            placeholder="veasna://relay-admin?…"
            autocomplete="off"
            spellcheck={false}
          />
        </label>
        <p class="hint">
          On the relay's computer, run <code>veasna-relay admin invite</code> and paste the link it prints. It works once,
          for 15 minutes.
        </p>
        <button class="primary" type="submit" disabled={busy() || !link().trim()}>
          {busy() ? "Linking…" : "Link relay"}
        </button>
      </form>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
    </section>
  );
}

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "mail", label: "Mail use" },
  { id: "admins", label: "Admins" },
  { id: "log", label: "Log" },
] as const;
type Tab = (typeof TABS)[number]["id"];

/** A relay's page: stats, mail use, admins and log. */
export function RelayPage(props: { relay: string; back: () => void }) {
  const [tab, setTab] = createSignal<Tab>("overview");
  const [note, setNote] = createSignal("");
  const [error, setError] = createSignal("");
  const [tick, setTick] = createSignal(0);

  const run = async (action: RelayAction, target = "", label = "") => {
    setError("");
    setNote("");
    try {
      const d = await api.relayAdminAction(props.relay, action, target, label);
      setNote(actionDone(action, d, humanSize));
      setTick((t) => t + 1);
      return d;
    } catch (e) {
      setError(errorText(e));
      return null;
    }
  };

  const onKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.id === tab());
    const next = e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowLeft" ? (i + TABS.length - 1) % TABS.length : -1;
    if (next < 0) return;
    e.preventDefault();
    setTab(TABS[next].id);
    document.getElementById(`rtab-${TABS[next].id}`)?.focus();
  };

  return (
    <>
      <header>
        <div class="row">
          <button class="icon" aria-label="Back to settings" onClick={() => props.back()}>
            ←
          </button>
          <h2>{host(props.relay)}</h2>
        </div>
      </header>
      <div class="page relay-page">
        <div class="tabs" role="tablist" aria-label="Relay" onKeyDown={onKey}>
          <For each={TABS}>
            {(t) => (
              <button
                id={`rtab-${t.id}`}
                role="tab"
                aria-selected={tab() === t.id}
                aria-controls={`rpanel-${t.id}`}
                tabIndex={tab() === t.id ? 0 : -1}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            )}
          </For>
        </div>
        <p class="notice-line" aria-live="polite">
          {note()}
        </p>
        <Show when={error()}>
          <p class="error" role="alert">
            {error()}
          </p>
        </Show>
        <div id={`rpanel-${tab()}`} role="tabpanel" aria-labelledby={`rtab-${tab()}`}>
          <Show when={tab() === "overview"}>
            <Overview relay={props.relay} tick={tick()} run={run} />
          </Show>
          <Show when={tab() === "mail"}>
            <MailUse relay={props.relay} tick={tick()} run={run} />
          </Show>
          <Show when={tab() === "admins"}>
            <Admins relay={props.relay} tick={tick()} run={run} gone={props.back} />
          </Show>
          <Show when={tab() === "log"}>
            <Log relay={props.relay} tick={tick()} />
          </Show>
        </div>
      </div>
    </>
  );
}

type Run = (action: RelayAction, target?: string, label?: string) => Promise<{ invite: string } | null>;

function Stat(props: { label: string; value: string; sub?: string }) {
  return (
    <div class="stat">
      <span class="stat-label">{props.label}</span>
      <strong class="stat-value">{props.value}</strong>
      <Show when={props.sub}>
        <span class="muted">{props.sub}</span>
      </Show>
    </div>
  );
}

function Chart(props: { title: string; values: number[]; describe: string }) {
  return (
    <figure class="spark">
      <figcaption>{props.title}</figcaption>
      <svg viewBox="0 0 300 48" preserveAspectRatio="none" role="img" aria-label={`${props.title}: ${props.describe}`}>
        <polyline points={sparkPoints(props.values, 300, 46)} fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" />
      </svg>
    </figure>
  );
}

function Overview(props: { relay: string; tick: number; run: Run }) {
  const [range, setRange] = createSignal<"day" | "month">("day");
  const [data, { refetch }] = createResource(
    () => range(),
    (r) => api.relayAdminStats(props.relay, r),
  );
  createEffect(on(() => props.tick, () => refetch(), { defer: true }));

  const series = (pick: (s: RelaySample) => number) => (data()?.history ?? []).map(pick);
  const describe = (vals: number[]) =>
    vals.length ? `now ${count(vals[vals.length - 1])}, highest ${count(Math.max(...vals))}` : "no data yet";

  return (
    <Show when={data()} fallback={<Loading error={data.error} retry={refetch} />}>
      {(d) => {
        const s = (): RelayStats => d().stats;
        const m = () => s().mailbox;
        const certDays = () => (s().cert_expires_ms ? Math.floor(((s().cert_expires_ms ?? 0) - Date.now()) / 86_400_000) : null);
        const refused = () =>
          Object.entries(m()?.refused ?? {})
            .filter(([, n]) => n > 0)
            .sort((a, b) => b[1] - a[1]);
        return (
          <>
            <div class="stat-grid">
              <Stat label="Running for" value={uptime(s().uptime_secs)} sub={`version ${s().version}`} />
              <Stat label="Connected now" value={count(s().access.connections)} sub={`highest ${count(s().peak_connections)}`} />
              <Stat label="Traffic" value={`${humanSize(s().traffic.bytes_in)} in`} sub={`${humanSize(s().traffic.bytes_out)} out`} />
              <Show when={m()}>
                {(mb) => (
                  <>
                    <Stat
                      label="Mailboxes"
                      value={count(mb().mailboxes)}
                      sub={mb().max_mailboxes ? `of ${count(mb().max_mailboxes)} · ${count(mb().online)} online` : `${count(mb().online)} online`}
                    />
                    <Stat
                      label="Mail waiting"
                      value={count(mb().mail)}
                      sub={`${humanSize(mb().bytes)}${mb().max_bytes ? ` · ${percentOf(mb().bytes, mb().max_bytes)} full` : ""}`}
                    />
                    <Stat label="Mail since start" value={`${count(mb().put)} in`} sub={`${count(mb().fetched)} collected`} />
                  </>
                )}
              </Show>
            </div>
            <Show when={certDays() !== null && (certDays() ?? 99) < 14}>
              <p class="warning" role="status">
                The relay's certificate runs out in {certDays()} {certDays() === 1 ? "day" : "days"}. Renew it soon, or apps can't
                connect.
              </p>
            </Show>
            <Show when={s().access.denied_total + s().access.over_capacity_total + s().traffic.conns_rate_limited > 0}>
              <p class="muted">
                Turned away since start: {count(s().access.denied_total)} not allowed, {count(s().access.over_capacity_total)} when
                full, {count(s().traffic.conns_rate_limited)} too fast.
              </p>
            </Show>

            <div class="row spread">
              <h3>History</h3>
              <div class="seg" role="group" aria-label="History length">
                <button aria-pressed={range() === "day"} onClick={() => setRange("day")}>
                  Last day
                </button>
                <button aria-pressed={range() === "month"} onClick={() => setRange("month")}>
                  Last month
                </button>
              </div>
            </div>
            <Show when={(d().history ?? []).length > 1} fallback={<p class="muted">History builds up while the relay runs.</p>}>
              <Chart title="Connected" values={series((h) => h.connections)} describe={describe(series((h) => h.connections))} />
              <Chart title="Mail waiting" values={series((h) => h.mail)} describe={describe(series((h) => h.mail))} />
              <Chart
                title={range() === "day" ? "Mail in, per minute" : "Mail in, per hour"}
                values={series((h) => h.put)}
                describe={describe(series((h) => h.put))}
              />
              <Chart
                title={range() === "day" ? "Mail refused, per minute" : "Mail refused, per hour"}
                values={series((h) => h.refused)}
                describe={describe(series((h) => h.refused))}
              />
            </Show>

            <Show when={refused().length > 0}>
              <h3>Mail refused since start</h3>
              <ul class="device-list">
                <For each={refused()}>
                  {([code, n]) => (
                    <li>
                      <span>{refusalName(code)}</span>
                      <strong>{count(n)}</strong>
                    </li>
                  )}
                </For>
              </ul>
            </Show>

            <h3>Maintenance</h3>
            <div class="form-actions start">
              <button onClick={() => props.run("reload")}>Reload lists and files</button>
              <Show when={m()}>
                <button onClick={() => props.run("prune")}>Remove expired mail now</button>
              </Show>
              <button onClick={() => refetch()}>Refresh</button>
            </div>
          </>
        );
      }}
    </Show>
  );
}

function Loading(props: { error: unknown; retry: () => void }) {
  return (
    <Show when={props.error} fallback={<p class="muted">Asking the relay…</p>}>
      <p class="error" role="alert">
        {errorText(props.error)}
      </p>
      <button onClick={() => props.retry()}>Try again</button>
    </Show>
  );
}

const PAGE = 50;
const SORTS = [
  { id: "bytes", label: "Most space" },
  { id: "mail", label: "Most messages" },
  { id: "oldest", label: "Oldest mail" },
  { id: "last_seen", label: "Last seen" },
  { id: "registered", label: "Newest" },
];

type Ask = { row: MailUsage; action: RelayAction; question: string; yes: string };

function MailUse(props: { relay: string; tick: number; run: Run }) {
  const [sort, setSort] = createSignal("bytes");
  const [offset, setOffset] = createSignal(0);
  const [names, setNames] = createSignal<Record<string, string>>({});
  const [ask, setAsk] = createSignal<Ask | null>(null);
  const [page, { refetch }] = createResource(
    () => [sort(), offset()] as const,
    ([s, o]) => api.relayAdminUsage(props.relay, s, o, PAGE),
  );
  createEffect(on(() => props.tick, () => refetch(), { defer: true }));

  const lookUp = async (root: string) => {
    const n = await api.relayAdminName(root).catch(() => "");
    setNames((m) => ({ ...m, [root]: n || "" }));
  };
  const name = (r: MailUsage) => whoIs(r, names()[r.root]);

  const confirm = async () => {
    const a = ask();
    if (!a) return;
    setAsk(null);
    await props.run(a.action, a.action === "block_root" ? a.row.root : a.row.mailbox);
  };

  const actions = (r: MailUsage): JSX.Element => (
    <div class="row-actions">
      <button
        disabled={r.mail === 0}
        onClick={() =>
          setAsk({ row: r, action: "clear_mailbox", question: `Remove the ${count(r.mail)} messages waiting for ${name(r)}? They never get them.`, yes: "Remove messages" })
        }
      >
        Clear
      </button>
      <button
        onClick={() =>
          setAsk({
            row: r,
            action: "drop_mailbox",
            question: `Remove ${name(r)}'s mailbox and everything in it? Their app makes a new one the next time it connects.`,
            yes: "Remove mailbox",
          })
        }
      >
        Remove
      </button>
      <Show when={!r.me}>
        <button
          class="danger"
          onClick={() =>
            setAsk({
              row: r,
              action: "block_root",
              question: `Block ${name(r)} from this relay? Their mailbox is removed and they can't make a new one until you unblock them.`,
              yes: "Block account",
            })
          }
        >
          Block
        </button>
      </Show>
    </div>
  );

  return (
    <>
      <div class="row spread">
        <p class="muted">Messages each account has waiting on this relay. Only sizes and times are shown.</p>
        <label class="inline-field">
          <span>Sort</span>
          <select
            value={sort()}
            onChange={(e) => {
              setOffset(0);
              setSort(e.currentTarget.value);
            }}
          >
            <For each={SORTS}>{(s) => <option value={s.id}>{s.label}</option>}</For>
          </select>
        </label>
      </div>
      <Show when={ask()}>
        {(a) => (
          <div class="link-panel" role="alertdialog" aria-labelledby="ask-q">
            <p id="ask-q">{a().question}</p>
            <div class="form-actions start">
              <button class={a().action === "block_root" ? "danger" : "primary"} onClick={confirm}>
                {a().yes}
              </button>
              <button onClick={() => setAsk(null)}>Cancel</button>
            </div>
          </div>
        )}
      </Show>
      <Show when={page()} fallback={<Loading error={page.error} retry={refetch} />}>
        {(p) => (
          <Show when={p().rows.length > 0} fallback={<p class="muted">No one keeps a mailbox here yet.</p>}>
            <table class="usage">
              <caption class="visually-hidden">Mail use by account</caption>
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  <th scope="col">Messages</th>
                  <th scope="col">Size</th>
                  <th scope="col">Oldest</th>
                  <th scope="col">Last seen</th>
                  <th scope="col">
                    <span class="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={p().rows}>
                  {(r) => (
                    <tr>
                      <th scope="row">
                        <span class="who-name">{name(r)}</span>
                        <span class="muted small block">
                          {[r.visitor ? "visitor" : "", r.badge ? "badge" : "", r.secured ? "" : "not secured"].filter(Boolean).join(" · ")}
                        </span>
                        <Show when={!r.me && !r.contact_name && !r.at_name && names()[r.root] === undefined}>
                          <button class="link small" onClick={() => lookUp(r.root)} aria-label={`Look up the name of ${shortKey(r.root)}`}>
                            Look up name
                          </button>
                        </Show>
                      </th>
                      <td>
                        {count(r.mail)}
                        <Show when={r.max_mail}>
                          <span class="muted small block">{percentOf(r.mail, r.max_mail)} of limit</span>
                        </Show>
                      </td>
                      <td>
                        {humanSize(r.bytes)}
                        <Show when={r.max_bytes}>
                          <span class="muted small block">{percentOf(r.bytes, r.max_bytes)} of limit</span>
                        </Show>
                      </td>
                      <td>{r.oldest_ms ? ago(r.oldest_ms) : "–"}</td>
                      <td>{r.last_seen_ms ? ago(r.last_seen_ms) : "–"}</td>
                      <td>{actions(r)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
            <div class="row spread">
              <span class="muted">
                {count(offset() + 1)}–{count(offset() + p().rows.length)} of {count(p().total)}
              </span>
              <div class="form-actions start">
                <button disabled={offset() === 0} onClick={() => setOffset(Math.max(0, offset() - PAGE))}>
                  Previous
                </button>
                <button disabled={offset() + p().rows.length >= p().total} onClick={() => setOffset(offset() + PAGE)}>
                  Next
                </button>
              </div>
            </div>
          </Show>
        )}
      </Show>
    </>
  );
}

function Admins(props: { relay: string; tick: number; run: Run; gone: () => void }) {
  const [data, { refetch }] = createResource(() => api.relayAdminAdmins(props.relay));
  createEffect(on(() => props.tick, () => refetch(), { defer: true }));
  const [invite, setInvite] = createSignal("");
  const [label, setLabel] = createSignal("");
  const [unlinking, setUnlinking] = createSignal(false);
  const [error, setError] = createSignal("");

  const makeInvite = async (e: Event) => {
    e.preventDefault();
    const d = await props.run("invite", "", label().trim());
    if (d) setInvite(d.invite);
  };

  const unlink = async () => {
    setError("");
    try {
      await api.relayAdminUnlink(props.relay);
      props.gone();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Show when={data()} fallback={<Loading error={data.error} retry={refetch} />}>
      {(d) => (
        <>
          <h3>Admins</h3>
          <ul class="device-list">
            <For each={d().admins}>
              {(a) => (
                <li>
                  <span class="text">
                    <strong>{a.label || "Unnamed device"}</strong>
                    <span class="muted"> {a.you ? "this computer" : a.last_used_ms ? `last used ${ago(a.last_used_ms)}` : "not used yet"}</span>
                  </span>
                  <Show when={!a.you}>
                    <button class="danger" onClick={() => props.run("revoke", a.id)} aria-label={`Remove ${a.label || "this admin"}`}>
                      Remove
                    </button>
                  </Show>
                </li>
              )}
            </For>
          </ul>
          <form onSubmit={makeInvite} class="row">
            <label class="inline-field">
              <span>Name for the new admin</span>
              <input type="text" value={label()} onInput={(e) => setLabel(e.currentTarget.value)} maxLength={64} placeholder="My phone" />
            </label>
            <button type="submit">Invite another admin</button>
          </form>
          <Show when={invite()}>
            <div class="link-panel">
              <p>Open this link in Veasna Lite or Nokor IM on the other device within 15 minutes. It works once.</p>
              <div class="link-box mono">{invite()}</div>
              <button onClick={() => navigator.clipboard.writeText(invite())}>Copy link</button>
            </div>
          </Show>

          <Show when={d().blocks.roots.length + d().blocks.endpoints.length > 0}>
            <h3>Blocked</h3>
            <ul class="device-list">
              <For each={d().blocks.roots}>
                {(b) => (
                  <li>
                    <span class="text">
                      Account <span class="mono">{shortKey(b.id)}</span>
                      <span class="muted"> since {ago(b.at_ms)}</span>
                    </span>
                    <button onClick={() => props.run("unblock_root", b.id)}>Unblock</button>
                  </li>
                )}
              </For>
              <For each={d().blocks.endpoints}>
                {(b) => (
                  <li>
                    <span class="text">
                      Device <span class="mono">{shortKey(b.id)}</span>
                      <span class="muted"> since {ago(b.at_ms)}</span>
                    </span>
                    <button onClick={() => props.run("unblock_endpoint", b.id)}>Unblock</button>
                  </li>
                )}
              </For>
            </ul>
          </Show>

          <h3>This computer</h3>
          <Show
            when={unlinking()}
            fallback={
              <button class="danger" onClick={() => setUnlinking(true)}>
                Unlink this relay
              </button>
            }
          >
            <div class="link-panel" role="alertdialog" aria-labelledby="unlink-q">
              <p id="unlink-q">Stop managing this relay from this computer? You need a new invite to link it again.</p>
              <div class="form-actions start">
                <button class="danger" onClick={unlink}>
                  Unlink
                </button>
                <button onClick={() => setUnlinking(false)}>Cancel</button>
              </div>
            </div>
          </Show>
          <Show when={error()}>
            <p class="error" role="alert">
              {error()}
            </p>
          </Show>
        </>
      )}
    </Show>
  );
}

const ACTION_NAMES: Record<string, string> = {
  redeem: "Linked an admin",
  clear_mailbox: "Cleared a mailbox",
  drop_mailbox: "Removed a mailbox",
  block_root: "Blocked an account",
  unblock_root: "Unblocked an account",
  block_endpoint: "Blocked a device",
  unblock_endpoint: "Unblocked a device",
  reload: "Reloaded",
  prune: "Removed expired mail",
  invite: "Made an admin invite",
  revoke: "Removed an admin",
};

function Log(props: { relay: string; tick: number }) {
  const [entries, { refetch }] = createResource(() => api.relayAdminAudit(props.relay, 200));
  createEffect(on(() => props.tick, () => refetch(), { defer: true }));
  return (
    <Show when={entries()} fallback={<Loading error={entries.error} retry={refetch} />}>
      {(list) => (
        <Show when={list().length > 0} fallback={<p class="muted">Nothing yet.</p>}>
          <p class="muted">Everything admins did on this relay, newest first. "Host" is someone on the relay's computer.</p>
          <ul class="device-list">
            <For each={list()}>
              {(e) => (
                <li>
                  <span class="text">
                    <strong>{ACTION_NAMES[e.action] ?? e.action}</strong>
                    <span class="muted">
                      {" "}
                      {e.target ? shortKey(e.target) : ""} {e.detail ? `· ${e.detail}` : ""}
                    </span>
                  </span>
                  <span class="muted">
                    {e.admin === "cli" ? "Host" : shortKey(e.admin)} · {ago(e.at_ms)}
                  </span>
                </li>
              )}
            </For>
          </ul>
        </Show>
      )}
    </Show>
  );
}

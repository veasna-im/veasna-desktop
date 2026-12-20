import { ChatPaper } from "../ui/Appearance";
// A new group, or an existing group's name and people: pick contacts, rename, invite, admins,
// leave (PROTOCOL §4.8.5–§4.8.9).
import { createSignal, For, Show } from "solid-js";
import { api, errorText, MAX_GROUP, type Contact, type Group } from "../api";
import { memberLine } from "../lib/group";
import { Avatar } from "../ui/Avatar";

export function GroupPage(props: {
  /** The group to show; none to start a new one. */
  group?: Group;
  contacts: Contact[];
  back: () => void;
  /** After creating or changing: the group's id. */
  done: (uid: string) => void;
}) {
  const g = () => props.group;
  const others = () => (g()?.members ?? []).filter((m) => !m.me).map((m) => m.root_hex);
  const [title, setTitle] = createSignal(g()?.title ?? "");
  const [picked, setPicked] = createSignal<string[]>(others());
  const [filter, setFilter] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [saved, setSaved] = createSignal("");
  const [confirmLeave, setConfirmLeave] = createSignal(false);

  /** The group has admins: only they change it (§4.8.7). */
  const managed = () => (g()?.admins.length ?? 0) > 0;
  /** This account may change the name and the people. */
  const canEdit = () => !g() || !managed() || g()!.i_admin;
  /** New people get an invite and join when they accept, instead of being added at once. */
  const inviting = () => !!g() && managed() && g()!.i_admin && g()!.all_support_admin;
  const isAdmin = (root: string) => g()?.admins.includes(root) ?? false;
  const onlyAdmin = () => !!g()?.i_admin && g()!.admins.length === 1 && g()!.members.length > 1;

  const approved = () => props.contacts.filter((c) => c.state === "approved" && !c.group);
  // Members who aren't your contacts stay listed, so you can see them and take them out.
  const strangers = () => (g()?.members ?? []).filter((m) => !m.me && !approved().some((c) => c.root_hex === m.root_hex));
  const members = () => (g()?.members ?? []).filter((m) => !m.me);
  const shown = () => approved().filter((c) => c.name.toLowerCase().includes(filter().trim().toLowerCase()));
  const toggle = (root: string) => {
    setSaved("");
    setPicked((p) => (p.includes(root) ? p.filter((r) => r !== root) : [...p, root]));
  };
  const full = () => picked().length + 1 >= MAX_GROUP;
  const changed = () => {
    const before = others().slice().sort().join();
    return title().trim() !== (g()?.title ?? "") || picked().slice().sort().join() !== before;
  };

  const save = async (e: Event) => {
    e.preventDefault();
    setError("");
    setSaved("");
    if (!title().trim()) {
      setError("Give the group a name.");
      return;
    }
    if (picked().length === 0) {
      setError("Pick at least one contact.");
      return;
    }
    setBusy(true);
    try {
      const cur = g();
      if (cur) {
        const newcomers = picked().filter((r) => !others().includes(r));
        // With invites, the list changes now only by the people taken out.
        const list = inviting() ? picked().filter((r) => others().includes(r)) : picked();
        const sameMembers = list.slice().sort().join() === others().slice().sort().join();
        const renamed = title().trim() !== cur.title;
        if (renamed || !sameMembers) {
          await api.updateGroup(cur.uid_hex, renamed ? title().trim() : null, sameMembers ? null : list);
        }
        if (inviting() && newcomers.length > 0) {
          for (const r of newcomers) await api.inviteToGroup(cur.uid_hex, r);
          setSaved(
            newcomers.length === 1
              ? "Invite sent. They join when they accept."
              : `${newcomers.length} invites sent. Each person joins when they accept.`,
          );
        } else {
          setSaved("Saved. Everyone in the group gets the change.");
        }
        props.done(cur.uid_hex);
      } else {
        const made = await api.createGroup(title().trim(), picked());
        props.done(made.uid_hex);
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const act = async (run: () => Promise<unknown>, ok: string) => {
    const cur = g();
    if (!cur) return;
    setError("");
    setSaved("");
    setBusy(true);
    try {
      await run();
      setSaved(ok);
      props.done(cur.uid_hex);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    const cur = g();
    if (!cur) return;
    setError("");
    try {
      await api.leaveGroup(cur.uid_hex);
      setConfirmLeave(false);
      props.done(cur.uid_hex);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const adminTag = (root: string) => (
    <Show when={isAdmin(root)}>
      {" "}
      <span class="muted">(admin)</span>
    </Show>
  );

  return (
    <>
      <header>
        <div class="row">
          <button class="icon" aria-label={g() ? "Back to the group" : "Back to chats"} onClick={() => props.back()}>
            ←
          </button>
          <h2>{g() ? "Group" : "New group"}</h2>
        </div>
      </header>
      <div class="page">
        <Show when={g()?.uid_hex}>{(id) => <ChatPaper root={id()} />}</Show>
        <Show when={g()?.notice}>
          <p class="notice" role="status">
            {g()!.notice}
          </p>
        </Show>
        <Show
          when={!g()?.left}
          fallback={
            <section class="section">
              <h3>{g()?.title}</h3>
              <p class="muted">
                {g()?.removed
                  ? "An admin took you out of this group. Its messages stay on this computer, and nothing new reaches you."
                  : "You left this group. Its messages stay on this computer, and nothing new reaches you."}
              </p>
            </section>
          }
        >
          <Show
            when={canEdit()}
            fallback={
              <section class="section" aria-labelledby="people-title">
                <h3>{g()?.title}</h3>
                <Show when={g()}>{(cur) => <p class="muted">{memberLine(cur())}</p>}</Show>
                <h3 id="people-title">People</h3>
                <p class="muted">Only the group's admins change its name and who is in it.</p>
                <ul class="pick-list">
                  <For each={members()}>
                    {(m) => (
                      <li class="check pick">
                        <Avatar root={m.root_hex} sha={null} name={m.name} />
                        <span>
                          {m.name || "Someone"}
                          {adminTag(m.root_hex)}
                        </span>
                      </li>
                    )}
                  </For>
                </ul>
              </section>
            }
          >
            <form onSubmit={save}>
              <section class="section">
                <label for="group-title">Group name</label>
                <input
                  id="group-title"
                  type="text"
                  maxLength={128}
                  value={title()}
                  onInput={(e) => {
                    setSaved("");
                    setTitle(e.currentTarget.value);
                  }}
                  placeholder="For example: Family"
                />
                <Show when={g()}>{(cur) => <p class="muted">{memberLine(cur())}</p>}</Show>
              </section>
              <section class="section" aria-labelledby="people-title">
                <h3 id="people-title">People</h3>
                <p class="muted">
                  Up to {MAX_GROUP} people, you included.{" "}
                  {!g()
                    ? "You are the group's admin: you choose its name and who is in it."
                    : managed()
                      ? inviting()
                        ? "People you add get an invite and join when they accept."
                        : "Some members use an older app, so people you add join at once."
                      : "This group has no admin, so everyone in it can add and remove people."}{" "}
                  Messages go straight to each person's devices, so they arrive when both of you are online.
                </p>
                <Show when={approved().length > 8}>
                  <label for="group-filter" class="visually-hidden">
                    Find a contact
                  </label>
                  <input id="group-filter" type="text" placeholder="Find a contact" value={filter()} onInput={(e) => setFilter(e.currentTarget.value)} />
                </Show>
                <ul class="pick-list">
                  <For each={shown()} fallback={<li class="muted">Add contacts first, then make a group with them.</li>}>
                    {(c) => (
                      <li>
                        <label class="check pick">
                          <input
                            type="checkbox"
                            checked={picked().includes(c.root_hex)}
                            disabled={(!picked().includes(c.root_hex) && full()) || isAdmin(c.root_hex)}
                            onChange={() => toggle(c.root_hex)}
                          />
                          <Avatar root={c.root_hex} sha={c.avatar} name={c.name} />
                          <span>
                            {c.name || "Unnamed"}
                            {adminTag(c.root_hex)}
                          </span>
                        </label>
                      </li>
                    )}
                  </For>
                  <For each={strangers()}>
                    {(m) => (
                      <li>
                        <label class="check pick">
                          <input
                            type="checkbox"
                            checked={picked().includes(m.root_hex)}
                            disabled={isAdmin(m.root_hex)}
                            onChange={() => toggle(m.root_hex)}
                          />
                          <Avatar root={m.root_hex} sha={null} name={m.name} />
                          <span>
                            {m.name || "Someone"} <span class="muted">(not one of your contacts)</span>
                            {adminTag(m.root_hex)}
                          </span>
                        </label>
                      </li>
                    )}
                  </For>
                </ul>
                <Show when={full()}>
                  <p class="muted">The group is full.</p>
                </Show>
              </section>
              <div class="form-actions">
                <button class="primary" type="submit" disabled={busy() || (!!g() && !changed())}>
                  {busy()
                    ? "Saving…"
                    : g()
                      ? "Save changes"
                      : `Create group${picked().length ? ` with ${picked().length + 1} people` : ""}`}
                </button>
              </div>
            </form>
          </Show>
          <Show when={g() && g()!.i_admin && (g()!.all_support_admin || onlyAdmin()) && members().some((m) => !m.admin)}>
            <section class="section" aria-labelledby="admins-title">
              <h3 id="admins-title">Admins</h3>
              <p class="muted">Admins change the group's name and people, and invite others. An admin stays an admin until they leave.</p>
              <ul class="pick-list">
                <For each={members().filter((m) => !m.admin)}>
                  {(m) => (
                    <li class="row">
                      <Avatar root={m.root_hex} sha={null} name={m.name} />
                      <span>{m.name || "Someone"}</span>
                      <button
                        disabled={busy()}
                        aria-label={`Make ${m.name || "this person"} an admin`}
                        onClick={() => act(() => api.makeGroupAdmins(g()!.uid_hex, [m.root_hex]), `${m.name || "They"} can now change the group too.`)}
                      >
                        Make admin
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </section>
          </Show>
          <Show when={g() && !managed() && g()!.all_support_admin}>
            <section class="section" aria-labelledby="claim-title">
              <h3 id="claim-title">No admin yet</h3>
              <p class="muted">
                Anyone in this group can add and remove people. Become its admin, and only admins can change it from then on.
              </p>
              <button disabled={busy()} onClick={() => act(() => api.claimGroupAdmin(g()!.uid_hex), "You are the group's admin now.")}>
                Become admin
              </button>
            </section>
          </Show>
          <Show when={error()}>
            <p class="error" role="alert">
              {error()}
            </p>
          </Show>
          <p class="muted" aria-live="polite">
            {saved()}
          </p>
          <Show when={g()}>
            <section class="section">
              <h3>Leave</h3>
              <p class="muted">
                {onlyAdmin()
                  ? "You're the group's only admin. Make someone else an admin before you leave."
                  : "The others get a new key without you. The messages stay on this computer."}
              </p>
              <Show
                when={confirmLeave()}
                fallback={
                  <button class="danger" disabled={onlyAdmin()} onClick={() => setConfirmLeave(true)}>
                    Leave group
                  </button>
                }
              >
                <div class="row">
                  <button class="danger" onClick={leave}>
                    Yes, leave
                  </button>
                  <button onClick={() => setConfirmLeave(false)}>Cancel</button>
                </div>
              </Show>
            </section>
          </Show>
        </Show>
      </div>
    </>
  );
}

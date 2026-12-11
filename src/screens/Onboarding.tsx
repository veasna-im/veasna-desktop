// Welcome: create an account (then back up its 24 words) or restore one.
import { createSignal, For, Match, Show, Switch } from "solid-js";
import { api, errorText } from "../api";
import { sameWord, wordsToCheck } from "../lib/format";
import mark from "../../brand/mark.svg";
import { LinkThisComputer } from "./Devices";

type Step = "welcome" | "create" | "restore" | "link";

export function Onboarding(props: { done: () => void }) {
  const [step, setStep] = createSignal<Step>("welcome");
  const [words, setWords] = createSignal<string[] | null>(null);

  return (
    <main class="onboarding">
      <div class="card">
        <Switch>
          <Match when={words()}>
            {(w) => <Backup words={w()} done={props.done} />}
          </Match>
          <Match when={step() === "welcome"}>
            <div class="welcome">
              <img class="logo" src={mark} alt="" />
              <h1>Welcome to Veasna Lite</h1>
              <p class="lead">
                A private messenger with no server in the middle. Your messages go straight from your computer to the
                people you write to, encrypted on the way.
              </p>
              <div class="button-stack">
                <button class="primary large" onClick={() => setStep("create")}>
                  Create a new account
                </button>
                <button class="large" onClick={() => setStep("link")}>
                  Link to an account I have
                </button>
                <button class="large" onClick={() => setStep("restore")}>
                  Restore with my 24 words
                </button>
              </div>
              <p class="hint">
                Have Veasna Lite on another computer? Link this one to it. Lost it? Restore with your 24 words.
              </p>
            </div>
          </Match>
          <Match when={step() === "create"}>
            <Create back={() => setStep("welcome")} created={setWords} />
          </Match>
          <Match when={step() === "restore"}>
            <Restore back={() => setStep("welcome")} done={props.done} />
          </Match>
          <Match when={step() === "link"}>
            <LinkThisComputer back={() => setStep("welcome")} done={props.done} />
          </Match>
        </Switch>
      </div>
    </main>
  );
}

function Create(props: { back: () => void; created: (w: string[]) => void }) {
  const [name, setName] = createSignal("");
  const [error, setError] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      props.created(await api.createAccount(name()));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit}>
      <h1>Create your account</h1>
      <p class="lead">It takes a moment. Nothing is sent anywhere until you add a contact.</p>
      <div class="field">
        <label for="name">Your name</label>
        <input
          id="name"
          type="text"
          autocomplete="name"
          maxLength={64}
          value={name()}
          onInput={(e) => setName(e.currentTarget.value)}
          aria-describedby="name-hint"
          autofocus
        />
        <p id="name-hint" class="hint">
          Your contacts see this name. You can use any name you like.
        </p>
      </div>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
      <div class="form-actions">
        <button type="button" onClick={() => props.back()}>
          Back
        </button>
        <button class="primary" type="submit" disabled={busy()}>
          {busy() ? "Creating…" : "Create account"}
        </button>
      </div>
    </form>
  );
}

/** Shows the 24 words, then asks for two of them. */
export function Backup(props: { words: string[]; done: () => void; later?: boolean }) {
  const [checking, setChecking] = createSignal(false);
  // eslint-disable-next-line solid/reactivity -- the words don't change while this screen is shown
  const pick = wordsToCheck(props.words.length);
  const [a, setA] = createSignal("");
  const [b, setB] = createSignal("");
  const [error, setError] = createSignal("");
  const check = async (e: Event) => {
    e.preventDefault();
    if (!sameWord(a(), props.words[pick[0]]) || !sameWord(b(), props.words[pick[1]])) {
      setError("Those words don't match. Look at your copy and try again.");
      return;
    }
    await api.confirmBackup();
    props.done();
  };
  return (
    <Show
      when={checking()}
      fallback={
        <section aria-labelledby="backup-title">
          <h1 id="backup-title">Write down your 24 words</h1>
          <div class="warning">
            <p>
              <strong>These words are your account.</strong> With them you can get it back on a new computer. Anyone who
              sees them can read your messages and write as you.
            </p>
            <p>Write them on paper and keep it somewhere safe. Don't take a photo or share them.</p>
          </div>
          <ol class="words" aria-label="Your 24 words, in order">
            <For each={props.words}>
              {(w, i) => (
                <li>
                  <span aria-hidden="true">{i() + 1}.</span>
                  {w}
                </li>
              )}
            </For>
          </ol>
          <div class="form-actions" classList={{ end: !props.later }}>
            <Show when={props.later}>
              <button onClick={() => props.done()}>Close</button>
            </Show>
            <button class="primary" onClick={() => setChecking(true)}>
              I wrote them down
            </button>
          </div>
        </section>
      }
    >
      <form onSubmit={check}>
        <h1>Check your words</h1>
        <p>To be sure your copy is right, type two of the words.</p>
        <div class="field">
          <label for="w1">Word {pick[0] + 1}</label>
          <input id="w1" type="text" autocomplete="off" spellcheck={false} value={a()} onInput={(e) => setA(e.currentTarget.value)} autofocus />
        </div>
        <div class="field">
          <label for="w2">Word {pick[1] + 1}</label>
          <input id="w2" type="text" autocomplete="off" spellcheck={false} value={b()} onInput={(e) => setB(e.currentTarget.value)} />
        </div>
        <Show when={error()}>
          <p class="error" role="alert">
            {error()}
          </p>
        </Show>
        <div class="form-actions">
          <button type="button" onClick={() => setChecking(false)}>
            Show the words again
          </button>
          <button class="primary" type="submit">
            Check
          </button>
        </div>
      </form>
    </Show>
  );
}

function Restore(props: { back: () => void; done: () => void }) {
  const [name, setName] = createSignal("");
  const [phrase, setPhrase] = createSignal("");
  const [error, setError] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const count = () => phrase().split(/[\s,;]+/).filter((w) => /[a-z]/i.test(w)).length;
  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.restoreAccount(name(), phrase());
      setPhrase("");
      props.done();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit}>
      <h1>Restore your account</h1>
      <p class="lead">Type the 24 words you wrote down when you made your account.</p>
      <div class="field">
        <label for="phrase">Your 24 words</label>
        <textarea
          id="phrase"
          rows={4}
          autocomplete="off"
          spellcheck={false}
          value={phrase()}
          onInput={(e) => setPhrase(e.currentTarget.value)}
          aria-describedby="phrase-hint"
          autofocus
        />
        <p id="phrase-hint" class="hint" aria-live="polite">
          Type them in order, with spaces between. {count()} of 24 words.
        </p>
      </div>
      <div class="field">
        <label for="rname">Your name</label>
        <input id="rname" type="text" maxLength={64} value={name()} onInput={(e) => setName(e.currentTarget.value)} />
        <p class="hint">Your contacts see this name.</p>
      </div>
      <p class="notice">
        Your contacts come back with your account. Older chats come over from your other devices while they are on.
      </p>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
      <div class="form-actions">
        <button type="button" onClick={() => props.back()}>
          Back
        </button>
        <button class="primary" type="submit" disabled={busy()}>
          {busy() ? "Restoring…" : "Restore"}
        </button>
      </div>
    </form>
  );
}

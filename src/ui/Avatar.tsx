// A person's picture, or their initials while they have none (or it hasn't arrived).
import { createResource, Show } from "solid-js";
import { api } from "../api";
import { initials } from "../lib/format";

// One fetch per picture: the key changes whenever the picture does.
const cache = new Map<string, Promise<string | null>>();

function load(root: string, sha: string): Promise<string | null> {
  const key = `${root}:${sha}`;
  let p = cache.get(key);
  if (!p) {
    p = api.avatar(root).then((url) => {
      if (!url) cache.delete(key); // not here yet: ask again next time
      return url;
    });
    cache.set(key, p);
  }
  return p;
}

/** `root` empty means yourself. `tick` re-checks a picture that was still on its way. */
export function Avatar(props: { root: string; sha: string | null | undefined; name: string; size?: "lg"; tick?: number }) {
  const [url] = createResource(
    () => (props.sha ? { root: props.root, sha: props.sha, tick: props.tick ?? 0 } : false),
    (k) => load(k.root, k.sha),
  );
  return (
    <Show
      when={url()}
      fallback={
        <span class="avatar" classList={{ lg: props.size === "lg" }} aria-hidden="true">
          {initials(props.name)}
        </span>
      }
    >
      {(src) => <img class="avatar" classList={{ lg: props.size === "lg" }} src={src()} alt="" />}
    </Show>
  );
}

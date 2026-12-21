// Voice messages (PROTOCOL §5.1): the recording bar that replaces the composer, and the player.
// Recording and playing happen in the window; the engine only stores and sends the file.
import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import {
  barCount,
  bars,
  clock,
  liveLevel,
  nextSpeed,
  pickType,
  pushLevel,
} from "../lib/voice";

const MAX_MS = 60 * 60 * 1000;
const SPEED_KEY = "veasna.voiceSpeed";

export interface Recording {
  audioB64: string;
  mimeType: string;
  durationMs: number;
  levels: number[];
}

/** Records from the microphone until Send or Cancel. Starts at once. */
export function Recorder(props: {
  send: (r: Recording) => void;
  cancel: () => void;
  failed: (why: string) => void;
}) {
  // eslint-disable-next-line solid/reactivity -- callbacks the chat passes once; read when recording ends
  const { send: done, cancel, failed } = props;
  const [elapsed, setElapsed] = createSignal(0);
  const [level, setLevel] = createSignal(0);
  const [strip, setStrip] = createSignal<number[]>([]);
  const [ready, setReady] = createSignal(false);
  let sendBtn: HTMLButtonElement | undefined;
  let stream: MediaStream | undefined;
  let rec: MediaRecorder | undefined;
  let ctx: AudioContext | undefined;
  let timer: number | undefined;
  let started = 0;
  const chunks: Blob[] = [];
  const levels: number[] = [];
  let finish: ((send: boolean) => void) | undefined;

  const stopAll = () => {
    window.clearInterval(timer);
    stream?.getTracks().forEach((t) => t.stop());
    void ctx?.close().catch(() => {});
  };

  onMount(async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      failed(
        "Veasna Lite can't use the microphone. Allow it in your system's privacy settings, then try again.",
      );
      return;
    }
    const type =
      typeof MediaRecorder === "undefined"
        ? null
        : pickType((t) => MediaRecorder.isTypeSupported(t));
    if (type === null) {
      stopAll();
      failed("This computer can't record voice messages in Veasna Lite.");
      return;
    }
    rec = new MediaRecorder(
      stream,
      type ? { mimeType: type, audioBitsPerSecond: 32_000 } : undefined,
    );
    rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
    ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    started = performance.now();
    rec.start(250);
    setReady(true);
    sendBtn?.focus();
    timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      levels.push(rms);
      const shown = liveLevel(rms);
      setLevel(shown);
      // A new bar every second tick (100 ms).
      if (levels.length % 2 === 0) setStrip((s) => pushLevel(s, shown));
      const ms = performance.now() - started;
      setElapsed(ms);
      if (ms >= MAX_MS) finish?.(true);
    }, 50);
  });

  finish = (send: boolean) => {
    finish = undefined;
    const durationMs = Math.round(performance.now() - started);
    if (!rec || rec.state === "inactive") {
      stopAll();
      cancel();
      return;
    }
    rec.onstop = () => {
      stopAll();
      if (!send) return cancel();
      if (durationMs < 1000)
        return failed(
          "Record a little longer: a voice message needs at least 1 second.",
        );
      const blob = new Blob(chunks, { type: rec?.mimeType || "audio/mp4" });
      if (blob.size === 0)
        return failed(
          "Nothing was recorded. Check the microphone and try again.",
        );
      const r = new FileReader();
      r.onload = () => {
        const url = String(r.result);
        done({
          audioB64: url.slice(url.indexOf(",") + 1),
          mimeType: blob.type,
          durationMs,
          levels,
        });
      };
      r.readAsDataURL(blob);
    };
    rec.stop();
  };

  onCleanup(() => {
    if (rec && rec.state !== "inactive") {
      rec.onstop = null;
      rec.stop();
    }
    stopAll();
  });

  return (
    <div
      class="recorder"
      role="group"
      aria-label="Recording a voice message"
      onKeyDown={(e) => {
        if (e.key === "Escape") finish?.(false);
      }}
    >
      <span class="rec-dot" aria-hidden="true" />
      <span class="rec-time" aria-hidden="true">
        {clock(elapsed())}
      </span>
      <span class="visually-hidden" aria-live="polite">
        {ready()
          ? "Recording. Press Send when you're done, or Escape to cancel."
          : "Starting the microphone…"}
      </span>
      <span
        class="rec-mic"
        aria-hidden="true"
        style={{ "--rec-level": String(level()) }}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
          <rect x="9" y="3" width="6" height="11" rx="3" fill="white" />
          <path
            d="M6 11a6 6 0 0 0 12 0M12 17v4"
            stroke="white"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      </span>
      <span class="rec-strip" aria-hidden="true">
        <For each={strip()}>
          {(v) => (
            <span style={{ height: `${Math.max(10, Math.round(v * 100))}%` }} />
          )}
        </For>
      </span>
      <button type="button" class="danger" onClick={() => finish?.(false)}>
        Cancel
      </button>
      <button
        type="button"
        class="primary"
        ref={sendBtn}
        disabled={!ready()}
        onClick={() => finish?.(true)}
      >
        Send
      </button>
    </div>
  );
}

// One voice message plays at a time in the whole app.
let playing: HTMLAudioElement | undefined;

/** A voice message: play / pause, a waveform that fills as it plays (and seeks), time and speed. */
export function VoicePlayer(props: {
  duration: number;
  waveform: number[];
  available: boolean;
  outgoing: boolean;
  listened: boolean;
  load: () => Promise<string | null>;
  played: () => void;
}) {
  const [pos, setPos] = createSignal(0);
  const [on, setOn] = createSignal(false);
  const [speed, setSpeed] = createSignal(
    Number(localStorage.getItem(SPEED_KEY)) || 1,
  );
  const [err, setErr] = createSignal("");
  let audio: HTMLAudioElement | undefined;
  const n = () => barCount(props.duration);
  const shown = () => bars(props.waveform, n());
  const total = () =>
    audio && Number.isFinite(audio.duration)
      ? audio.duration * 1000
      : props.duration;

  const ensure = async () => {
    if (audio) return audio;
    const url = await props.load();
    if (!url) {
      setErr("This voice message can't be played here.");
      return undefined;
    }
    const a = new Audio(url);
    a.ontimeupdate = () => setPos(a.currentTime * 1000);
    a.onpause = () => setOn(false);
    a.onplay = () => setOn(true);
    a.onended = () => {
      setOn(false);
      setPos(0);
    };
    a.onerror = () =>
      setErr("This computer can't play this recording's format.");
    audio = a;
    return a;
  };

  const toggle = async () => {
    setErr("");
    const a = await ensure();
    if (!a) return;
    if (!a.paused) return a.pause();
    if (playing && playing !== a) playing.pause();
    playing = a;
    a.playbackRate = speed();
    try {
      await a.play();
      if (!props.outgoing && !props.listened) props.played();
    } catch {
      setErr("This computer can't play this recording's format.");
    }
  };

  const seek = async (fraction: number) => {
    const a = await ensure();
    if (!a) return;
    a.currentTime = Math.max(0, Math.min(1, fraction)) * (total() / 1000);
    setPos(a.currentTime * 1000);
  };

  const cycle = () => {
    const s = nextSpeed(speed());
    setSpeed(s);
    localStorage.setItem(SPEED_KEY, String(s));
    if (audio) audio.playbackRate = s;
  };

  onCleanup(() => {
    audio?.pause();
    if (playing === audio) playing = undefined;
  });

  const fraction = () => Math.min(1, pos() / Math.max(1, total()));
  return (
    <div class="voice">
      <button
        type="button"
        class="voice-play"
        disabled={!props.available}
        aria-label={on() ? "Pause voice message" : "Play voice message"}
        onClick={toggle}
      >
        {on() ? "❚❚" : "▶"}
      </button>
      <div
        class="voice-wave"
        role="slider"
        tabindex={props.available ? 0 : -1}
        aria-label="Position in the voice message"
        aria-valuemin={0}
        aria-valuemax={Math.round(total() / 1000)}
        aria-valuenow={Math.round(pos() / 1000)}
        aria-valuetext={`${clock(pos())} of ${clock(total())}`}
        onPointerDown={(e) => {
          if (!props.available) return;
          const el = e.currentTarget;
          el.setPointerCapture(e.pointerId);
          const at = (x: number) => {
            const r = el.getBoundingClientRect();
            return (x - r.left) / r.width;
          };
          void seek(at(e.clientX));
          el.onpointermove = (m) => void seek(at(m.clientX));
          el.onpointerup = () => {
            el.onpointermove = null;
            el.onpointerup = null;
          };
        }}
        onKeyDown={(e) => {
          const step = 5000 / Math.max(1, total());
          if (e.key === "ArrowRight") void seek(fraction() + step);
          else if (e.key === "ArrowLeft") void seek(fraction() - step);
          else if (e.key === " " || e.key === "Enter") void toggle();
          else return;
          e.preventDefault();
        }}
      >
        <For each={shown()}>
          {(v, i) => (
            <span
              classList={{ done: (i() + 0.5) / n() <= fraction() }}
              style={{ height: `${Math.max(12, Math.round((v / 31) * 100))}%` }}
            />
          )}
        </For>
      </div>
      <span class="voice-time">
        {clock(on() || pos() > 0 ? pos() : total())}
      </span>
      <button
        type="button"
        class="voice-speed"
        onClick={cycle}
        aria-label={`Playback speed ${speed()}×. Change speed`}
      >
        {speed()}×
      </button>
      <Show when={!props.listened}>
        <span class="voice-new" title="Not played yet">
          <span class="visually-hidden">Not played yet</span>
        </span>
      </Show>
      <Show when={!props.available}>
        <span class="muted">The recording is on its way…</span>
      </Show>
      <Show when={err()}>
        <span class="error" role="alert">
          {err()}
        </span>
      </Show>
    </div>
  );
}

// Scans a QR code with the camera. Frames stay in this window and are never saved or sent.
import { onCleanup, onMount } from "solid-js";
import jsQR from "jsqr";

export function CameraScanner(props: {
  found: (text: string) => void;
  failed: (why: string) => void;
  cancel: () => void;
}) {
  let video: HTMLVideoElement | undefined;
  let stream: MediaStream | undefined;
  let frame = 0;
  let stopped = false;
  const canvas = document.createElement("canvas");

  const stop = () => {
    stopped = true;
    cancelAnimationFrame(frame);
    stream?.getTracks().forEach((t) => t.stop());
  };
  onCleanup(stop);

  const scan = () => {
    if (stopped || !video) return;
    if (video.readyState >= 2 && video.videoWidth > 0) {
      // A smaller frame is enough for a code held up to the camera, and much faster.
      const scale = Math.min(1, 640 / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" });
        if (code?.data) {
          stop();
          props.found(code.data);
          return;
        }
      }
    }
    frame = requestAnimationFrame(scan);
  };

  onMount(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      props.failed("The camera isn't available in this app here. Pick a picture of the code instead.");
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      if (stopped) return stop();
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
      frame = requestAnimationFrame(scan);
    } catch (e) {
      const denied = e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
      props.failed(
        denied
          ? "Veasna Lite may not use the camera. Allow it in your system's privacy settings, or pick a picture of the code."
          : "No camera was found. Pick a picture of the code instead.",
      );
    }
  });

  return (
    <div class="scanner">
      <div class="viewfinder">
        <video ref={video} muted playsinline aria-label="Camera view" />
        <span class="frame" aria-hidden="true" />
      </div>
      <p class="hint" aria-live="polite">
        Looking for a QR code…
      </p>
      <button
        onClick={() => {
          stop();
          props.cancel();
        }}
      >
        Stop the camera
      </button>
    </div>
  );
}

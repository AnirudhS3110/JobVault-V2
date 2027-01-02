import type { View } from "./math";

/** One reader and writer per scene. All reads of a frame happen before all writes, so the layout is worked out once. */
export interface Part<T = unknown> {
  read(view: View): T;
  write(value: T): void;
  /** Back to the finished picture, when the visitor turns motion off. */
  finish(): void;
}

const HEADER_HEIGHT = 64;
const parts = new Set<Part>();
let motionOff: MediaQueryList | undefined;
let queued = false;

function frame() {
  queued = false;
  if (motionOff?.matches) return;
  const view: View = {
    height: window.innerHeight,
    bar: HEADER_HEIGHT,
    left: document.documentElement.scrollHeight - window.innerHeight - window.scrollY,
  };
  const all = [...parts];
  const values = all.map((part) => part.read(view));
  all.forEach((part, i) => part.write(values[i]));
}

/** Works everything out again, for a change that is not a scroll. */
export function requestFrame() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(frame);
}

function onPreference() {
  if (motionOff?.matches) parts.forEach((part) => part.finish());
  else requestFrame();
}

/** Adds a scene to the shared loop. Returns the function that removes it. */
export function addPart<T>(part: Part<T>): () => void {
  const entry = part as Part;
  if (parts.size === 0) {
    motionOff = window.matchMedia("(prefers-reduced-motion: reduce)");
    motionOff.addEventListener("change", onPreference);
    window.addEventListener("scroll", requestFrame, { passive: true });
    window.addEventListener("resize", requestFrame, { passive: true });
    window.addEventListener("load", requestFrame);
  }
  parts.add(entry);
  requestFrame();
  return () => {
    parts.delete(entry);
    if (parts.size > 0) return;
    motionOff?.removeEventListener("change", onPreference);
    window.removeEventListener("scroll", requestFrame);
    window.removeEventListener("resize", requestFrame);
    window.removeEventListener("load", requestFrame);
  };
}

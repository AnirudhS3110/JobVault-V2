/** Pure scroll arithmetic. Positions are relative to the window, as getBoundingClientRect gives them. */
export interface View {
  /** Window height. */
  height: number;
  /** Height of the sticky header, which covers the top of the window. */
  bar: number;
  /** How far the page can still scroll down. */
  left: number;
}
export interface Box { top: number; height: number }

export function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** Where p is between a and b, from 0 to 1. For giving one step its share of a scene. */
export function part(p: number, a: number, b: number): number {
  return clamp((p - a) / (b - a));
}

/** 0 when a scene enters at the bottom, 1 when it rests in the middle, or as far as the page lets it come. */
export function sceneProgress(box: Box, view: View): number {
  const from = view.height * 0.88;
  const rest = Math.max(view.bar + 24, (view.height - box.height) / 2);
  const to = Math.max(rest, box.top - view.left);
  return clamp((from - box.top) / Math.max(1, from - to));
}

/** The same for a scene that is held still inside a taller track. It is done a little before the track lets go. */
export function heldProgress(track: Box, view: View): number {
  const spare = track.height - (view.height - view.bar);
  const from = view.height * 0.55;
  return clamp((from - track.top) / (from - view.bar + spare * 0.88));
}

/** Opacity and offset of a text: in from the bottom, out under the header, plain in between. */
export function textFade(box: Box, view: View, entered = false): { opacity: number; y: number } {
  const start = view.height * 0.98;
  const lowest = box.top - view.left;
  const end = Math.max(view.height * 0.8, lowest);
  const come = entered || lowest >= view.height * 0.97 ? 1 : clamp((start - box.top) / Math.max(1, start - end));
  const go = clamp((box.top + box.height - view.bar) / (view.height * 0.13));
  return { opacity: Math.min(come, go), y: (1 - come) * 28 - (1 - go) * 14 };
}

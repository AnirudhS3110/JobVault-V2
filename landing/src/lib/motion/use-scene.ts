"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { addPart } from "./loop";
import { heldProgress, sceneProgress } from "./math";

/** A scene that is held still: `pin` is the sticky element, `track` the taller element around it. */
export interface Hold { track: RefObject<HTMLElement | null>; pin: RefObject<HTMLElement | null> }

/**
 * Calls `draw` with the scene's progress (0 to 1) whenever it changes, for values that move continuously. It writes to
 * the DOM through refs and must not set state. `draw(1)` is the finished picture, which the server also renders.
 */
export function useSceneProgress(ref: RefObject<Element | null>, draw: (p: number) => void, hold?: Hold) {
  const latest = useRef(draw);
  useEffect(() => { latest.current = draw; });
  const track = hold?.track, pin = hold?.pin;
  useEffect(() => {
    let last = -1;
    return addPart<number>({
      read(view) {
        if (track?.current && pin?.current && getComputedStyle(pin.current).position === "sticky") {
          return heldProgress(track.current.getBoundingClientRect(), view);
        }
        const box = ref.current?.getBoundingClientRect();
        return box && box.height > 0 ? sceneProgress(box, view) : last;
      },
      write(p) { if (p !== last && p >= 0) { last = p; latest.current(p); } },
      finish() { last = 1; latest.current(1); },
    });
  }, [ref, track, pin]);
}

/**
 * The scene's current step, for changes that jump. `stepOf` turns progress into a number or word; the component renders
 * again only when it changes. The server and visitors without motion get `stepOf(1)`, the finished picture.
 */
export function useSceneStep<T extends string | number>(ref: RefObject<Element | null>, stepOf: (p: number) => T, hold?: Hold): T {
  const [step, setStep] = useState<T>(() => stepOf(1));
  useSceneProgress(ref, (p) => setStep(stepOf(p)), hold);
  return step;
}

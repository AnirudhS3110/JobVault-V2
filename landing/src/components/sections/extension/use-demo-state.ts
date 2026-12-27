"use client";

import { useEffect, useState, type RefObject } from "react";
import { addPart } from "@/lib/motion/loop";
import styles from "./demo.module.css";
import { COLLECTABLE } from "./posts";

export type Stage = "collect" | "send" | "review";
export interface DemoState {
  /** Posts collected so far. */
  count: number;
  stage: Stage;
  /** The review panel sits in the dock beside the chapters, where the window has room. */
  docked: boolean;
}

/* The same query as the `pinned:` variant in globals.css. */
const PINNED = "(min-width: 60rem) and (min-height: 44rem)";
const FINISHED: DemoState = { count: COLLECTABLE.length, stage: "review", docked: false };

/** A chip that flies from a post's mark to the side panel when the post is collected. */
function fly(from: DOMRect, to: DOMRect) {
  if (from.bottom < 0 || from.top > window.innerHeight || !document.body.animate) return;
  const chip = document.createElement("span");
  chip.className = styles.fly;
  chip.setAttribute("aria-hidden", "true");
  chip.textContent = "Collected";
  document.body.appendChild(chip);
  const end = `translate(${to.left + 28}px, ${to.top + 8}px)`;
  chip.animate(
    [
      { transform: `translate(${from.left}px, ${from.top}px)`, opacity: 1 },
      { transform: end, opacity: 0.9, offset: 0.85 },
      { transform: end, opacity: 0 },
    ],
    { duration: 650, easing: "cubic-bezier(.16,1,.3,1)" },
  ).onfinish = () => chip.remove();
}

/** Where the demo stands at this scroll position, so that it runs backwards too. The server renders it finished. */
export function useDemoState(root: RefObject<HTMLElement | null>): DemoState {
  const [state, setState] = useState<DemoState>(FINISHED);

  useEffect(() => {
    let last: DemoState | null = null;
    const find = (selector: string) => root.current?.querySelector<HTMLElement>(selector) ?? null;
    const top = (selector: string) => find(selector)?.getBoundingClientRect().top ?? Infinity;
    const posts = [...(root.current?.querySelectorAll<HTMLElement>("[data-hiring]") ?? [])];

    return addPart<DemoState>({
      read(view) {
        const wide = window.matchMedia("(min-width: 60rem)").matches;
        // A post counts once its head is above this line. On a phone the line is above the bottom bar.
        const line = wide ? view.height * 0.66 : view.height - 190;
        let stage: Stage = "collect";
        if (top("[data-chapter=send]") < view.height * (wide ? 0.62 : 0.72)) stage = "send";
        if (top("[data-chapter=review]") < view.height * (wide ? 0.58 : 0.45)) stage = "review";
        const passed = posts.filter((post) => post.getBoundingClientRect().top + 60 < line).length;
        return { count: stage === "collect" ? passed : posts.length, stage, docked: window.matchMedia(PINNED).matches };
      },
      write(next) {
        if (last && next.count === last.count && next.stage === last.stage && next.docked === last.docked) return;
        if (last && next.stage === "collect" && next.count === last.count + 1) {
          const mark = posts[next.count - 1]?.querySelector("[data-mark]");
          const list = find("[data-list]");
          if (mark && list) fly(mark.getBoundingClientRect(), list.getBoundingClientRect());
        }
        last = next;
        setState(next);
      },
      finish() {
        last = null;
        setState(FINISHED);
      },
    });
  }, [root]);

  return state;
}

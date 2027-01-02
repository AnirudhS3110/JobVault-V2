"use client";

import { useRef } from "react";
import styles from "./demo.module.css";
import { Feed } from "./feed";
import { ReviewPanel } from "./review-panel";
import { SidePanel } from "./side-panel";
import { useDemoState } from "./use-demo-state";

const CHAPTER = "max-w-140 pt-14 pb-10 pinned:flex pinned:flex-col pinned:justify-center";
const HEADING = "text-[clamp(1.75rem,3.4vw,2.6rem)]";
const TEXT = "mt-3 max-w-120 text-lg text-muted";

/** The scroll demo: posts are collected from the feed, ticked and sent, then checked and added. */
export function Demo() {
  const root = useRef<HTMLDivElement>(null);
  const { count, stage, docked } = useDemoState(root);
  const reviewing = docked && stage === "review";

  return (
    <div ref={root} className="wrap min-[60rem]:grid min-[60rem]:grid-cols-[minmax(0,1fr)_23.5rem] min-[60rem]:gap-x-[clamp(2rem,6vw,6rem)]">
      <div className="min-w-0 min-[60rem]:col-start-1 min-[60rem]:row-start-1">
        <p data-fade className="max-w-136 pt-8 pb-5 text-[0.9375rem] text-muted">
          <strong className="text-ink">Scroll and watch.</strong> A made-up LinkedIn feed. This is one example: it works the same way on
          other websites. The scan is on. The copper tabs are drawn for this demonstration: the extension adds nothing to the page.
        </p>
        <Feed collected={count} />
        <div data-chapter="send" className={`${CHAPTER} pinned:min-h-[40vh]`}>
          <h3 data-fade className={HEADING}>Tick the ones you want. Press Send.</h3>
          <p data-fade className={TEXT}>Nothing leaves your browser until then. The posts go to your Pending posts page.</p>
        </div>
      </div>

      <aside
        aria-label="Example of the JobVault side panel"
        className="z-20 max-[60rem]:-mx-[clamp(1rem,4vw,2.5rem)] max-[60rem]:moving:sticky max-[60rem]:moving:bottom-0 min-[60rem]:col-start-2 min-[60rem]:row-span-2 min-[60rem]:row-start-1 min-[60rem]:pt-6"
      >
        <div className="grid justify-items-center min-[60rem]:sticky min-[60rem]:top-[calc(var(--head)+1.25rem)] min-[60rem]:items-start min-[60rem]:justify-items-stretch">
          <div className={`w-full [grid-area:1/1] max-[60rem]:max-w-120 ${styles.swap} ${reviewing ? styles.away : ""}`}>
            <SidePanel count={count} sending={stage !== "collect"} />
          </div>
          {docked ? (
            <div className={`w-full [grid-area:1/1] ${styles.swap} ${reviewing ? "" : styles.away}`}>
              <ReviewPanel />
            </div>
          ) : null}
        </div>
      </aside>

      <div className="min-w-0 min-[60rem]:col-start-1 min-[60rem]:row-start-2">
        <div data-chapter="review" className={`${CHAPTER} pinned:min-h-[46vh]`}>
          <h3 data-fade className={HEADING}>Check what was read, then add it.</h3>
          <p data-fade className={TEXT}>
            JobVault reads each post with your own Gemini key. A detail the post doesn&apos;t state stays empty. Nothing is published
            before you add it.
          </p>
          {/* Held scenes show this panel in the dock instead. */}
          <div className="mt-8 pinned:hidden">
            <ReviewPanel />
          </div>
        </div>
      </div>
    </div>
  );
}

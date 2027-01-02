"use client";

import { useRef } from "react";
import { part } from "@/lib/motion/math";
import { useSceneProgress, useSceneStep } from "@/lib/motion/use-scene";
import styles from "./reel.module.css";

/** Where the strip rests, and the finished picture. */
const REST = -9;

/** The "Collected" tab comes up once the post has nearly arrived. */
function stepOf(p: number): number {
  return p >= 0.85 ? 1 : 0;
}

/** A post with nothing to read: only the shape of one going past. */
function Blank({ lines }: { lines: 2 | 3 }) {
  return (
    <div className="grid h-28 content-center gap-[0.7rem] rounded-lg border border-[#c08a58] p-5">
      <i className="h-[0.55rem] w-[42%] rounded-[0.3rem] bg-[#a8703c]" />
      <i className="h-[0.55rem] w-[88%] rounded-[0.3rem] bg-[#a8703c]" />
      {lines === 3 ? <i className="h-[0.55rem] w-[64%] rounded-[0.3rem] bg-[#a8703c]" /> : null}
    </div>
  );
}

/** Posts scroll past and one is collected. Decoration, on wide windows only. */
export function Reel() {
  const ref = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const collected = useSceneStep(ref, stepOf) === 1;
  useSceneProgress(ref, (p) => strip.current?.style.setProperty("--ty", `${6 + (REST - 6) * part(p, 0, 0.85)}rem`));

  return (
    <div ref={ref} aria-hidden="true" className={`hidden h-88 overflow-hidden min-[60rem]:block ${styles.window}`}>
      <div ref={strip} className="grid translate-y-[var(--ty,-9rem)] gap-5">
        <Blank lines={3} />
        <Blank lines={2} />
        <div className="relative z-0 mt-[1.6rem] rounded-[0_0.5rem_0.5rem_0.5rem] bg-sheet px-5 pt-[1.1rem] pb-5 text-ink">
          <span className={`absolute bottom-[calc(100%-1px)] left-0 -z-10 inline-flex items-center rounded-t-lg bg-[#f5f0e8] px-[0.8rem] py-[0.3rem] text-[0.8125rem] font-semibold text-[#6d3c12] moving:transition-[opacity,translate] moving:duration-500 moving:ease-out-strong ${collected ? "" : "translate-y-full opacity-0"}`}>
            Collected
          </span>
          <b className="block font-serif text-[1.35rem] leading-[1.3] font-semibold">Backend Intern</b>
          <small className="text-[0.9375rem] text-muted">Tilegrid Labs · Bengaluru, hybrid</small>
        </div>
        <Blank lines={3} />
      </div>
    </div>
  );
}

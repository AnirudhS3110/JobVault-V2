"use client";

import { useRef } from "react";
import { part } from "@/lib/motion/math";
import { useSceneProgress } from "@/lib/motion/use-scene";
import { jobLine } from "./example-ui";

const SCORE = 86;

export function ScoreExample() {
  const ref = useRef<HTMLDivElement>(null);
  const out = useRef<HTMLSpanElement>(null);
  useSceneProgress(ref, (p) => {
    if (out.current) out.current.textContent = `${Math.round(SCORE * part(p, 0.1, 0.95))}%`;
  });
  return (
    <div ref={ref} className={`${jobLine} mt-5 text-[0.9375rem]`}>
      <span>
        <b className="block">Frontend Developer Intern</b>
        <small className="block text-muted">Strong match · Saral Freight</small>
      </span>
      <span ref={out} className="min-w-16 text-right font-serif text-[1.75rem] font-semibold text-copper tabular-nums">{`${SCORE}%`}</span>
    </div>
  );
}

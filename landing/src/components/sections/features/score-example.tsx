"use client";

import { useRef } from "react";
import { part } from "@/lib/motion/math";
import { useSceneProgress } from "@/lib/motion/use-scene";
import { stage } from "./example-ui";

const SCORE = 86;
/** Listed under the job whose score counts up. */
const OTHERS = [
  { title: "Backend Intern", company: "Tilegrid Labs", score: 72 },
  { title: "QA Engineer", company: "Kavach Health", score: 58 },
];

const row = "flex items-center justify-between gap-4 py-5 first:pt-0 last:pb-0";
const number = "min-w-16 text-right font-serif font-semibold tabular-nums";

export function ScoreExample() {
  const ref = useRef<HTMLDivElement>(null);
  const out = useRef<HTMLSpanElement>(null);
  useSceneProgress(ref, (p) => {
    if (out.current) out.current.textContent = `${Math.round(SCORE * part(p, 0.1, 0.95))}%`;
  });
  return (
    <div ref={ref} className={stage}>
      <ul className="divide-y divide-rule">
        <li className={row}>
          <span>
            <b className="block text-[1.125rem]">Frontend Developer Intern</b>
            <small className="mt-1 block text-[0.9375rem] text-muted">Strong match · Saral Freight</small>
          </span>
          <span ref={out} className={`${number} text-[2.5rem] leading-none text-copper`}>{`${SCORE}%`}</span>
        </li>
        {OTHERS.map((job) => (
          <li key={job.title} className={row}>
            <span>
              <b className="block font-medium">{job.title}</b>
              <small className="mt-1 block text-[0.9375rem] text-muted">{job.company}</small>
            </span>
            <span className={`${number} text-2xl text-muted`}>{job.score}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

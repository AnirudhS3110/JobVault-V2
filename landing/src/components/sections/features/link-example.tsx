"use client";

import { Check, Link2 } from "lucide-react";
import { useRef } from "react";
import { part } from "@/lib/motion/math";
import { useSceneProgress, useSceneStep } from "@/lib/motion/use-scene";
import { icon, inputBox, pillSolid } from "./example-ui";
import motion from "./motion.module.css";

const STAGES = ["Waiting in line", "Checking the address", "Opening the page", "Reading the job details"];

/** Tens: stages finished. Units: 1 while the next one runs. A hundred more once the button is pressed. */
function stepOf(p: number): number {
  const n = part(p, 0.48, 0.98) * STAGES.length;
  const done = Math.floor(n);
  return (p > 0.44 ? 100 : 0) + done * 10 + (n > done ? 1 : 0);
}

export function LinkExample() {
  const ref = useRef<HTMLDivElement>(null);
  const url = useRef<HTMLSpanElement>(null);
  const step = useSceneStep(ref, stepOf);
  // The address types itself in, which is a continuous change.
  useSceneProgress(ref, (p) => {
    if (url.current) url.current.style.clipPath = `inset(0 ${100 * (1 - part(p, 0, 0.4))}% 0 0)`;
  });
  const done = Math.floor((step % 100) / 10);
  const running = step % 10 === 1;

  return (
    <div ref={ref} className="mt-5 text-[0.9375rem]">
      <div className="flex flex-wrap gap-2">
        <span className={`${inputBox} flex min-h-11! max-w-full min-w-0 flex-[1_1_14rem] items-center gap-2 overflow-hidden bg-sheet whitespace-nowrap`}>
          <Link2 aria-hidden="true" className={icon} />
          <span ref={url}>https://careers.tilegrid.example/jobs/142</span>
        </span>
        <span className={`${pillSolid} ${step >= 100 ? motion.tap : ""}`}>Read the posting</span>
      </div>
      <ul className="mt-[0.9rem] flex flex-wrap gap-x-5 gap-y-[0.35rem] text-sm text-muted">
        {STAGES.map((stage, i) => {
          const ok = i < done;
          const now = i === done && running;
          return (
            <li key={stage} className={`flex items-center gap-[0.35rem] moving:transition-[color,opacity] ${now ? "text-ink" : ok ? "" : "opacity-45"}`}>
              <Check aria-hidden="true" className={`${icon} text-copper moving:transition-[opacity,scale] moving:ease-out-strong ${ok ? "" : "scale-30 opacity-0"}`} />
              {stage}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

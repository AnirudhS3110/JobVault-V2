"use client";

import { Bookmark, ChevronDown, Search } from "lucide-react";
import { useRef } from "react";
import { useSceneStep } from "@/lib/motion/use-scene";
import { icon, pillPlain, stage } from "./example-ui";

/** The first two are picked as you scroll. */
const PICKED = ["Work mode: Hybrid", "Location: Bengaluru"];
const OPEN = ["Skills"];

const chip = "inline-flex items-center gap-[0.4rem] rounded-[0.45rem] border px-[0.8rem] py-[0.45rem]";
const unset = "border-input-rule bg-sheet";

/** How many filters are set, plus 10 once the matching job is there. */
function stepOf(p: number): number {
  const set = PICKED.filter((_, i) => p > 0.35 + i * 0.2).length;
  return set + (p >= 0.75 ? 10 : 0);
}

export function FilterExample() {
  const ref = useRef<HTMLDivElement>(null);
  const step = useSceneStep(ref, stepOf);
  const set = step % 10;
  const found = step >= 10;

  return (
    <div ref={ref} className={stage}>
      <span className={`${chip} ${unset} min-h-11 w-full text-muted`}>
        <Search aria-hidden="true" className={icon} />
        Title, company or skill
      </span>
      <div className="mt-3 flex flex-wrap gap-2 text-[0.9375rem]">
        {PICKED.map((label, i) => (
          <span key={label} className={`${chip} moving:transition-colors moving:duration-300 ${i < set ? "border-copper bg-wash font-semibold" : unset}`}>
            {/* A hidden bold copy holds the width, so nothing moves when the filter is set. */}
            <span data-label={label} className="inline-grid after:invisible after:col-start-1 after:row-start-1 after:font-semibold after:content-[attr(data-label)]">
              <span className="col-start-1 row-start-1">{label}</span>
            </span>
            <ChevronDown aria-hidden="true" className={icon} />
          </span>
        ))}
        {OPEN.map((label) => (
          <span key={label} className={`${chip} ${unset}`}>
            {label}
            <ChevronDown aria-hidden="true" className={icon} />
          </span>
        ))}
      </div>
      <div className={`mt-7 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-rule pt-6 moving:transition-[opacity,translate] moving:duration-500 moving:ease-out-strong ${found ? "" : "translate-y-4 opacity-0"}`}>
        <span>
          <b className="block">Backend Intern</b>
          <small className="mt-1 block text-[0.9375rem] text-muted">Tilegrid Labs · Bengaluru · ₹30,000/month</small>
        </span>
        <span className={pillPlain}>
          <Bookmark aria-hidden="true" className={icon} />
          Save
        </span>
      </div>
    </div>
  );
}

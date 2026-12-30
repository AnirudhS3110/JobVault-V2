"use client";

import { Compass, Plus, Sparkles, Table2, User, Users, type LucideIcon } from "lucide-react";
import { useRef } from "react";
import { useSceneStep } from "@/lib/motion/use-scene";

const TABS: { label: string; icon: LucideIcon }[] = [
  { label: "Tracker", icon: Table2 },
  { label: "Explore", icon: Compass },
  { label: "For you", icon: Sparkles },
  { label: "Communities", icon: Users },
];

const round = "grid size-12 shrink-0 place-items-center rounded-full border";

/** A ring draws the eye to the Add button. */
function stepOf(p: number): number {
  return p > 0.6 ? 1 : 0;
}

/** A picture of the app's bottom bar on a phone. */
export function PhoneExample() {
  const ref = useRef<HTMLDivElement>(null);
  const ringed = useSceneStep(ref, stepOf) === 1;
  return (
    <div ref={ref} aria-hidden="true" className="flex max-w-88 self-start items-center justify-between gap-2">
      <span className={`${round} border-input-rule bg-sheet`}><User className="size-[1.1rem]" /></span>
      <span className="flex min-w-0 flex-1 justify-around rounded-4xl border border-rule bg-sheet px-1 py-2 text-[0.6875rem] font-medium">
        {TABS.map(({ label, icon: Icon }) => (
          <span key={label} className="grid justify-items-center gap-[0.1rem]">
            <Icon className="size-[1.1rem]" />
            {label}
          </span>
        ))}
      </span>
      <span className={`${round} border-copper bg-copper text-on-copper moving:transition-shadow moving:duration-400 ${ringed ? "shadow-[0_0_0_0.4rem_var(--wash)]" : ""}`}>
        <Plus className="size-[1.1rem]" />
      </span>
    </div>
  );
}

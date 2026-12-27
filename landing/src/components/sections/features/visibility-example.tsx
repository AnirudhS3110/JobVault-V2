"use client";

import { Globe, Lock, Users, type LucideIcon } from "lucide-react";
import { useRef } from "react";
import { useSceneStep } from "@/lib/motion/use-scene";
import { icon } from "./example-ui";

const CHOICES: { label: string; icon: LucideIcon }[] = [
  { label: "Public", icon: Globe },
  { label: "Community", icon: Users },
  { label: "Private", icon: Lock },
];

/** The choice goes from private to public and settles on community. */
function stepOf(p: number): number {
  return p < 0.4 ? 2 : p < 0.75 ? 0 : 1;
}

export function VisibilityExample() {
  const ref = useRef<HTMLDivElement>(null);
  const chosen = useSceneStep(ref, stepOf);
  return (
    <div ref={ref} className="mt-5 grid grid-cols-3 overflow-hidden rounded-[0.45rem] border border-input-rule text-center text-[0.9375rem] font-medium">
      {CHOICES.map(({ label, icon: Icon }, i) => (
        <span
          key={label}
          className={`flex items-center justify-center gap-[0.3rem] px-2 py-[0.45rem] not-first:border-l not-first:border-input-rule max-[23.5rem]:px-1 moving:transition-colors moving:duration-300 ${i === chosen ? "bg-copper text-on-copper" : ""}`}
        >
          <Icon aria-hidden="true" className={`${icon} max-[23.5rem]:hidden`} />
          {label}
          {i === chosen ? <span className="sr-only">, chosen</span> : null}
        </span>
      ))}
    </div>
  );
}

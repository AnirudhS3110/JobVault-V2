"use client";

import { Globe, Lock, Users, type LucideIcon } from "lucide-react";
import { useRef } from "react";
import { useSceneStep } from "@/lib/motion/use-scene";
import { icon } from "./example-ui";

const CHOICES: { label: string; who: string; icon: LucideIcon }[] = [
  { label: "Public", who: "every signed-in user", icon: Globe },
  { label: "Community", who: "the ones you tick", icon: Users },
  { label: "Private", who: "only you", icon: Lock },
];

/** The choice goes from private to public and settles on community. */
function stepOf(p: number): number {
  return p < 0.4 ? 2 : p < 0.75 ? 0 : 1;
}

export function VisibilityExample() {
  const ref = useRef<HTMLDivElement>(null);
  const chosen = useSceneStep(ref, stepOf);
  return (
    <div ref={ref} className="self-start overflow-hidden rounded-lg border border-input-rule bg-sheet text-[0.9375rem]">
      {CHOICES.map(({ label, who, icon: Icon }, i) => (
        <p
          key={label}
          className={`flex items-center gap-2.5 px-3.5 py-2.5 not-first:border-t not-first:border-rule moving:transition-colors moving:duration-300 ${i === chosen ? "bg-copper text-on-copper" : ""}`}
        >
          <Icon aria-hidden="true" className={icon} />
          <span>
            <b className="font-semibold">{label}</b>: {who}
            {i === chosen ? <span className="sr-only">, chosen</span> : null}
          </span>
        </p>
      ))}
    </div>
  );
}

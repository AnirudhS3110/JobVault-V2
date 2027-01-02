"use client";

import { Copy } from "lucide-react";
import { useRef } from "react";
import { useSceneStep } from "@/lib/motion/use-scene";
import { icon, jobLine, pillPlain } from "./example-ui";
import motion from "./motion.module.css";
import { Swap } from "./swap";

function stepOf(p: number): number {
  return p > 0.7 ? 1 : 0;
}

export function ContactExample() {
  const ref = useRef<HTMLDivElement>(null);
  const copied = useSceneStep(ref, stepOf) === 1;
  return (
    <div ref={ref} className={`${jobLine} self-start text-[0.9375rem]`}>
      <span className="min-w-0">
        <b className="block">Kavach Health</b>
        <small className="block text-muted">hiring@kavach.example</small>
      </span>
      <span className={`${pillPlain} ${copied ? motion.tap : ""}`}>
        <Copy aria-hidden="true" className={icon} />
        <Swap before="Copy" after="Copied" done={copied} />
      </span>
    </div>
  );
}

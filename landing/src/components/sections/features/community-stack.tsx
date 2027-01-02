"use client";

import { Bookmark, Copy } from "lucide-react";
import { useRef } from "react";
import { useSceneStep } from "@/lib/motion/use-scene";
import { icon, inputBox, pillPlain, pillSolid, sheet } from "./example-ui";
import motion from "./motion.module.css";
import { Swap } from "./swap";

const CARDS = 4;
const BUTTONS = 3;

/** Tens: cards that have arrived. Units: buttons that have been pressed. */
function stepOf(p: number): number {
  const cards = Array.from({ length: CARDS }, (_, i) => p >= 0.02 + i * 0.1).filter(Boolean).length;
  const pressed = Array.from({ length: BUTTONS }, (_, i) => p >= 0.5 + i * 0.2).filter(Boolean).length;
  return cards * 10 + pressed;
}

export function CommunityStack() {
  const ref = useRef<HTMLDivElement>(null);
  const step = useSceneStep(ref, stepOf);
  const cards = Math.floor(step / 10);
  const pressed = step % 10;
  const card = (i: number) =>
    `${sheet} moving:transition-[opacity,translate] moving:duration-500 moving:ease-out-strong ${i < cards ? "" : "translate-y-5 opacity-0"}`;
  const tap = (i: number) => (i < pressed ? motion.tap : "");

  return (
    <div ref={ref} className="grid min-w-0 gap-3">
      <div className={card(0)}>
        <b>Invite people</b>
        <div className="mt-[0.6rem] flex flex-wrap items-center gap-2">
          <span className={`${inputBox} min-w-0 flex-[1_1_13rem] truncate`}>jobvault.example/invite/7Qm2xD</span>
          <span className={`${pillSolid} ${tap(0)}`}>
            <Copy aria-hidden="true" className={icon} />
            <Swap before="Copy link" after="Copied" done={pressed > 0} />
          </span>
        </div>
      </div>
      <div className={`${card(1)} flex items-center gap-3`}>
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-margin text-[0.9375rem] font-semibold text-muted">NK</span>
        <div className="min-w-0 flex-1">
          <b className="block">Nikhil Kumar</b>
          <small className="block text-muted">Asked to join</small>
        </div>
        <span className={`${pillSolid} ${tap(1)}`}>
          <Swap before="Approve" after="Approved" done={pressed > 1} />
        </span>
      </div>
      <div className={`${card(2)} flex items-center gap-3`}>
        <div className="min-w-0 flex-1">
          <b className="block">Backend Intern</b>
          <small className="block text-muted">Tilegrid Labs · shared by Arjun</small>
        </div>
        <span className={`${pillPlain} ${tap(2)}`}>
          <Bookmark aria-hidden="true" className={`${icon} moving:transition-[fill] ${pressed > 2 ? "fill-current" : ""}`} />
          <Swap before="Save" after="Saved" done={pressed > 2} />
        </span>
      </div>
      <div className={card(3)}>
        <b>Who can share jobs</b>
        <div className="mt-[0.6rem] grid gap-2">
          <span className="flex items-center gap-[0.6rem] font-semibold">
            <i aria-hidden="true" className="size-[1.1rem] shrink-0 rounded-full border-[0.34rem] border-copper" />
            Everyone
          </span>
          <span className="flex items-center gap-[0.6rem]">
            <i aria-hidden="true" className="size-[1.1rem] shrink-0 rounded-full border-[1.5px] border-input-rule" />
            Only the admin and moderators
          </span>
        </div>
      </div>
    </div>
  );
}

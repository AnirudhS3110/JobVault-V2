"use client";

import { useRef, type ReactNode } from "react";
import { useSceneStep } from "@/lib/motion/use-scene";
import { GroupChat, chatStep } from "./group-chat";

/**
 * Client side because holding the section still needs refs to it and to its content. The story comes in as children,
 * so it stays server rendered.
 */
export function WhyScene({ children }: { children: ReactNode }) {
  const track = useRef<HTMLElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const chat = useRef<HTMLElement>(null);
  const step = useSceneStep(chat, chatStep, { track, pin });

  return (
    <section
      ref={track}
      id="why"
      aria-labelledby="why-title"
      className="on-dark bg-vault py-[clamp(4rem,9vw,7.5rem)] text-vault-ink pinned:h-[calc(190vh-var(--head))] pinned:py-0"
    >
      <div
        ref={pin}
        className="wrap grid gap-12 min-[60rem]:grid-cols-[7fr_5fr] min-[60rem]:items-center min-[60rem]:gap-24 pinned:sticky pinned:top-(--head) pinned:h-[calc(100vh-var(--head))] pinned:content-center"
      >
        {children}
        <GroupChat ref={chat} step={step} />
      </div>
    </section>
  );
}

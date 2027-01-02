"use client";

import { Link2 } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { LogoMark } from "@/components/ui/logo-mark";
import { addPart } from "@/lib/motion/loop";
import { useSceneStep } from "@/lib/motion/use-scene";
import { PATHS, STEPS, type Path } from "./data";
import { Diagram, stepAt } from "./diagram";

/** Lights the numbers of the list as each step comes up the window. Unmarked steps, as sent by the server, are lit. */
function useLitSteps(list: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const items = [...(list.current?.querySelectorAll<HTMLElement>("[data-route-step]") ?? [])];
    return addPart<boolean[]>({
      read: (view) => items.map((item) => item.getBoundingClientRect().top < view.height * 0.72),
      write: (lit) => items.forEach((item, i) => { item.dataset.lit = String(lit[i]); }),
      finish: () => items.forEach((item) => delete item.dataset.lit),
    });
  }, [list]);
}

/** The line under the diagram that says what the current step does, while the diagram is held on screen. */
function Explanation({ path, step }: { path: Path; step: number }) {
  const n = Math.max(1, step);
  const { text } = STEPS[n - 1];
  const words = typeof text === "string" ? text : text[path];
  return (
    <p aria-hidden="true" className="mt-5 hidden min-h-[3.2rem] text-center text-lg text-night-ink pinned:block">
      <b className="mr-[0.6rem] inline-grid size-[1.9rem] place-items-center rounded-full bg-night-copper text-[0.9375rem] text-on-night-copper">{n}</b>
      {words.charAt(0).toUpperCase() + words.slice(1)}
    </p>
  );
}

/** The tabs, the diagram and, as `children`, the list of steps. The chosen path is put on the wrapper for the list. */
export function Route({ children }: { children: ReactNode }) {
  const [path, setPath] = useState<Path>("link");
  const track = useRef<HTMLDivElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const hold = { track, pin };
  const step = useSceneStep(svg, stepAt, hold);
  useLitSteps(list);

  function onKeyDown(event: KeyboardEvent, index: number) {
    const last = PATHS.length - 1;
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setPath(PATHS[next].id);
    tabs.current[next]?.focus();
  }

  return (
    <div className="group/route" data-path={path}>
      <div ref={track} className="pinned:mt-10 pinned:h-[270vh]">
        <div ref={pin} className="pinned:sticky pinned:top-(--head) pinned:flex pinned:h-[calc(100vh-var(--head))] pinned:flex-col pinned:justify-center">
          <div
            role="tablist"
            aria-label="How the job arrives"
            className="mt-10 flex flex-wrap gap-[0.35rem] border-b-2 border-night-copper pinned:mt-0 [@media(scripting:none)]:hidden"
          >
            {PATHS.map((item, i) => (
              <button
                key={item.id}
                ref={(el) => { tabs.current[i] = el; }}
                type="button"
                role="tab"
                id={`how-tab-${item.id}`}
                aria-selected={path === item.id}
                aria-controls="how-diagram how-steps"
                tabIndex={path === item.id ? 0 : -1}
                onClick={() => setPath(item.id)}
                onKeyDown={(event) => onKeyDown(event, i)}
                className="inline-flex min-h-[2.875rem] cursor-pointer items-center gap-2 rounded-t-[0.6rem] border border-b-0 border-night-rule px-[1.1rem] text-[0.9375rem] font-semibold text-night-ink aria-selected:border-night-copper aria-selected:bg-night-copper aria-selected:text-on-night-copper"
              >
                {item.id === "link"
                  ? <Link2 aria-hidden="true" className="size-[1.15em]" />
                  : <LogoMark dark className="size-[1.15em]" />}
                {item.tab}
              </button>
            ))}
          </div>
          <div id="how-diagram" role="tabpanel" aria-labelledby={`how-tab-${path}`}>
            <Diagram path={path} step={step} svgRef={svg} hold={hold} />
            <Explanation path={path} step={step} />
          </div>
        </div>
      </div>
      <div ref={list} id="how-steps">{children}</div>
    </div>
  );
}

"use client";

import { useEffect, useRef, type RefObject } from "react";
import { useSceneProgress, type Hold } from "@/lib/motion/use-scene";
import { EDGE_LABELS, EDGES, NODES, NUMBERS, PATHS, STEP_COUNT, VIEW_BOX, type DiagramNode, type Path } from "./data";

/** The step the dot is on at progress p: 0 before it has set off, 9 when done. */
export function stepAt(p: number): number {
  return p <= 0 ? 0 : Math.min(STEP_COUNT, Math.floor(p * STEP_COUNT) + 1);
}

const FADE = "moving:transition-opacity moving:duration-250";

function Node({ node, path }: { node: DiagramNode; path: Path }) {
  const dim = node.dimOn === path;
  const x = node.x + node.pad;
  return (
    <g className={dim ? "opacity-55" : undefined}>
      <rect
        x={node.x} y={node.y} width={node.width} height={node.height} rx={8}
        className={`fill-night-sheet stroke-night-rule stroke-[1.5] ${dim && node.dashedWhenDim ? "[stroke-dasharray:6_5]" : ""}`}
      />
      <text x={x} y={node.titleY} className="fill-night-ink text-[16px] font-semibold">{node.title}</text>
      {node.subs.map((sub) => (
        <text key={sub.text} x={x} y={sub.y} className="fill-night-muted text-[13px]">{sub.text}</text>
      ))}
      {node.inner?.map((box) => (
        <g key={box.text}>
          <rect x={x} y={box.y} width={228} height={34} rx={6} className="fill-night-inner stroke-night-rule stroke-[1.5]" />
          <text x={x + 12} y={box.y + 22} className="fill-night-muted text-[13px]">{box.text}</text>
        </g>
      ))}
    </g>
  );
}

function StepNumber({ n, at, lit }: { n: number; at: [number, number]; lit: boolean }) {
  return (
    <g transform={`translate(${at[0]} ${at[1]})`} className={`${FADE} ${lit ? "" : "opacity-20"}`}>
      <circle r={12} className="fill-night-copper" />
      <text y={4.5} textAnchor="middle" className="fill-on-night-copper text-[13px] font-bold">{n}</text>
    </g>
  );
}

interface DiagramProps {
  path: Path;
  /** The step the route has reached, 0 to 9. */
  step: number;
  svgRef: RefObject<SVGSVGElement | null>;
  hold: Hold;
}

/** The architecture picture: the edges light up in turn and a dot walks along the current one. */
export function Diagram({ path, step, svgRef, hold }: DiagramProps) {
  const packet = useRef<SVGCircleElement>(null);
  const current = useRef<SVGPathElement>(null);
  const edges = EDGES.filter((edge) => !edge.only || edge.only === path);
  const active = step > 0 ? edges.findIndex((edge) => edge.step?.[path] === step) : -1;

  const progress = useRef(1);

  // The dot moves with every frame, so it is written through refs. It crosses an edge in the first 80% of a step.
  function placeDot() {
    const dot = packet.current;
    if (!dot) return;
    const x = progress.current * STEP_COUNT;
    const edge = current.current;
    const moving = x > 0 && x < STEP_COUNT && edge !== null && edge.dataset.step === String(stepAt(progress.current));
    dot.style.opacity = moving ? "1" : "0";
    if (!moving) return;
    const point = edge.getPointAtLength(edge.getTotalLength() * Math.min(1, (x % 1) / 0.8));
    dot.setAttribute("cx", String(point.x));
    dot.setAttribute("cy", String(point.y));
  }
  useSceneProgress(svgRef, (p) => { progress.current = p; placeDot(); }, hold);
  // The current edge changes when a new step or the other path is rendered, with or without a scroll.
  useEffect(placeDot);

  const numbers = (below: boolean) =>
    NUMBERS.filter((item) => Boolean(item.below) === below).map((item) => (
      <StepNumber key={item.n} n={item.n} at={item.at[path]} lit={item.n <= step} />
    ));

  return (
    <svg
      ref={svgRef}
      viewBox={VIEW_BOX}
      role="img"
      aria-label={PATHS.find((item) => item.id === path)?.description}
      className="mt-8 hidden h-auto w-full overflow-visible font-sans min-[60rem]:block pinned:mt-6 pinned:max-h-[calc(100vh-var(--head)-14rem)]"
    >
      <defs>
        <marker id="how-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto">
          <path d="M0 0L10 5L0 10z" className="fill-night-edge" />
        </marker>
        <marker id="how-arrow-route" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto">
          <path d="M0 0L10 5L0 10z" className="fill-night-copper" />
        </marker>
      </defs>

      {edges.map((edge, i) => (
        <path
          key={`${path}-${edge.d}`}
          ref={i === active ? current : undefined}
          data-step={edge.step?.[path]}
          d={edge.d}
          markerEnd={edge.noArrow ? undefined : edge.route ? "url(#how-arrow-route)" : "url(#how-arrow)"}
          className={`fill-none ${edge.route ? "stroke-night-copper stroke-[2.75]" : "stroke-night-edge stroke-[1.5]"} ${edge.dashed ? "[stroke-dasharray:6_5]" : ""} ${FADE} ${(edge.step?.[path] ?? 0) > step ? "opacity-20" : ""}`}
        />
      ))}

      {NODES.map((node) => <Node key={node.title} node={node} path={path} />)}

      {EDGE_LABELS.filter((label) => !label.only || label.only === path).map((label) => (
        <text key={label.lines[0]} x={label.x} y={label.y} className="fill-night-muted text-[13px]">
          {label.lines.map((line, i) => (
            <tspan key={line} x={label.x} dy={i === 0 ? 0 : 16}>{line}</tspan>
          ))}
        </text>
      ))}

      {numbers(true)}
      <circle ref={packet} r={8} aria-hidden="true" className="fill-packet opacity-0" />
      {numbers(false)}
    </svg>
  );
}

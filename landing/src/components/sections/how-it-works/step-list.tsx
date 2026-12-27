import { Fragment } from "react";
import { PATHS, STEPS, type Path, type Step } from "./data";

/* The wrapper carries the chosen path; its text is brighter. Without scripts the tabs are gone and the link path stays. */
const CHOSEN: Record<Path, string> = {
  link: "group-data-[path=link]/route:text-night-ink",
  ext: "group-data-[path=ext]/route:text-night-ink",
};

function StepText({ text }: { text: Step["text"] }) {
  const look = "text-[0.9375rem] text-night-muted";
  if (typeof text === "string") return <p data-fade className={look}>{text}</p>;
  return PATHS.map(({ id, label }) => (
    <p key={id} data-fade className={`${look} [&+p]:mt-[0.35rem] ${CHOSEN[id]}`}>
      <b className="font-semibold text-night-ink">{label}</b> {text[id]}
    </p>
  ));
}

/** The nine steps as text, with both paths, in the server's HTML. */
export function StepList() {
  return (
    <ol className="mt-7 min-[60rem]:mt-12 min-[60rem]:grid min-[60rem]:grid-flow-col min-[60rem]:grid-cols-2 min-[60rem]:grid-rows-[repeat(5,auto)] min-[60rem]:gap-x-16 pinned:mt-0">
      {STEPS.map((step, i) => (
        <li
          key={i}
          data-route-step
          className="group/step relative pb-6 pl-12 before:absolute before:top-8 before:bottom-0 before:left-[0.95rem] before:w-0.5 before:bg-night-copper last:before:hidden min-[60rem]:border-t min-[60rem]:border-night-rule min-[60rem]:pt-4 min-[60rem]:pb-[1.1rem] min-[60rem]:before:hidden"
        >
          <span
            aria-hidden="true"
            className="absolute top-0 left-0 grid size-8 place-items-center rounded-full bg-night-copper text-sm font-bold text-on-night-copper group-data-[lit=false]/step:bg-night-sheet group-data-[lit=false]/step:text-night-ink min-[60rem]:top-4 moving:transition-colors moving:duration-250"
          >
            {i + 1}
          </span>
          <span data-fade className="mb-[0.35rem] flex min-h-8 flex-wrap items-center gap-x-2 gap-y-[0.3rem] font-semibold">
            {step.nodes.map((node, n) => (
              <Fragment key={node}>
                {n > 0 && (
                  <>
                    <span aria-hidden="true">→</span>
                    <span className="sr-only">to</span>
                  </>
                )}
                <span className="inline-block rounded-[0.4rem] border border-night-rule bg-night-sheet px-[0.6rem] py-[0.15rem] text-[0.9375rem]">{node}</span>
              </Fragment>
            ))}
          </span>
          <StepText text={step.text} />
        </li>
      ))}
    </ol>
  );
}

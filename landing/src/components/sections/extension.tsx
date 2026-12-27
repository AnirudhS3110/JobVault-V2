import { Puzzle } from "lucide-react";
import { Demo } from "./extension/demo";
import { GetExtension } from "./extension/get-extension";

/** The page's highlight: the browser extension. */
export function Extension() {
  return (
    <section id="extension" aria-labelledby="ext-title">
      <div className="wrap pt-[clamp(3rem,5vw,4rem)]">
        <h2 id="ext-title" data-fade className="text-[clamp(2.6rem,6.5vw,4.75rem)] tracking-[-0.025em]">
          <span className="mb-6 flex w-fit items-center gap-2.5 rounded-lg bg-copper py-2.5 pr-5 pl-4 font-sans text-[clamp(1.25rem,2.4vw,1.625rem)] leading-[1.2] tracking-normal text-on-copper">
            <Puzzle aria-hidden="true" className="size-[1.2em]" />
            Browser extension
          </span>{" "}
          You scroll. It files.
        </h2>
        <p data-fade className="mt-4 max-w-152 text-[1.15rem] text-muted">
          <strong className="text-ink">A small add-on for Chrome and Brave on a computer.</strong> While you browse LinkedIn, job boards
          or company career pages, it collects the jobs you come across. You tick the ones worth keeping and send them to JobVault.
        </p>
      </div>
      <Demo />
      <GetExtension />
    </section>
  );
}

import { Check } from "lucide-react";
import type { ReactNode } from "react";

function Key({ children }: { children: ReactNode }) {
  return (
    <span className="inline-block rounded-md border border-input-rule px-1.5 text-[0.9375rem] font-medium whitespace-nowrap text-ink">
      {children}
    </span>
  );
}

const STEPS: { title: string; text: ReactNode }[] = [
  {
    title: "Get the extension",
    text: <>Sign in, open <span className="whitespace-nowrap"><Key>Get the extension</Key>,</span> download and unzip it, then choose <Key>Load unpacked</Key> on your browser&apos;s extensions page.</>,
  },
  {
    title: "Start the scan",
    text: <>Open the side panel and press <span className="whitespace-nowrap"><Key>Start scan</Key>.</span> It stays on until you press <span className="whitespace-nowrap"><Key>Stop scan</Key>.</span></>,
  },
  {
    title: "Scroll as you usually do",
    text: <>Job posts collect in the side panel. The number on the toolbar icon shows how many.</>,
  },
  {
    title: "Tick and send",
    text: <>Tick the posts you want and press <span className="whitespace-nowrap"><Key>Send</Key>.</span> Remove any that aren&apos;t for you.</>,
  },
  {
    title: "Review in Pending posts",
    text: <>Fill in anything missing, choose who can see each job, then add it.</>,
  },
];

const FACTS = [
  "It doesn't click, scroll or change the page.",
  "It collects only while the scan is on.",
  "A post is sent only when you press Send.",
  "Reading posts and links needs your own Gemini API key.",
];

export function GetExtension() {
  return (
    <div className="border-t border-rule bg-sheet py-[clamp(4.5rem,9vw,7rem)]">
      <div className="wrap grid gap-12 min-[60rem]:grid-cols-[5fr_7fr] min-[60rem]:gap-20">
        <div>
          <h3 data-fade className="text-[clamp(2rem,4.6vw,3.25rem)]">The extension, start to finish</h3>
          <p data-fade className="mt-4 text-[1.15rem] text-muted">
            For Chrome and Brave on a computer. You download it from JobVault and add it by hand.
          </p>
          <ul className="mt-8 grid gap-3">
            {FACTS.map((fact) => (
              <li key={fact} data-fade className="flex items-start gap-3">
                <Check aria-hidden="true" className="mt-1 size-[1.15rem] shrink-0 text-copper" />
                {fact}
              </li>
            ))}
          </ul>
        </div>
        <ol className="border-b border-rule">
          {STEPS.map((step, i) => (
            <li key={step.title} data-fade className="grid grid-cols-[3.5rem_minmax(0,1fr)] content-start gap-x-2 border-t border-rule py-5.5">
              <span aria-hidden="true" className="row-span-2 font-serif text-[2.5rem] leading-none font-semibold text-copper">{i + 1}</span>
              <h4 className="text-[1.3rem]">{step.title}</h4>
              <p className="mt-1 text-muted">{step.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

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
    title: "Download it from JobVault",
    text: <>Sign in, open <span className="whitespace-nowrap"><Key>Get the extension</Key>,</span> download and unzip it, then choose <Key>Load unpacked</Key> on your browser&apos;s extensions page.</>,
  },
  {
    title: "Press Start scan and browse as usual",
    text: <>Jobs collect in the side panel. The number on the icon shows how many.</>,
  },
  {
    title: "Tick, send and review",
    text: <>Tick the jobs you want and press <span className="whitespace-nowrap"><Key>Send</Key>.</span> They wait in Pending posts until you check and add them.</>,
  },
];

const FACTS = [
  "It doesn't click, scroll or change the page.",
  "Nothing is sent until you press Send.",
  "Reading posts and links needs your own Gemini API key.",
];

export function GetExtension() {
  return (
    <div className="border-t border-rule bg-sheet py-[clamp(3rem,4vw,3.5rem)]">
      <div className="wrap">
        <h3 data-fade className="text-[clamp(2rem,4.6vw,2.75rem)]">Get the extension</h3>
        <ol className="mt-6 grid min-[60rem]:grid-cols-3 min-[60rem]:gap-x-10">
          {STEPS.map((step, i) => (
            <li key={step.title} data-fade className="grid grid-cols-[2.75rem_minmax(0,1fr)] content-start gap-x-2 border-t border-rule py-5">
              <span aria-hidden="true" className="row-span-2 font-serif text-[2.25rem] leading-none font-semibold text-copper">{i + 1}</span>
              <h4 className="text-xl">{step.title}</h4>
              <p className="mt-1 text-muted">{step.text}</p>
            </li>
          ))}
        </ol>
        <ul className="grid gap-3 border-t border-rule pt-5 min-[60rem]:grid-cols-3 min-[60rem]:gap-x-10">
          {FACTS.map((fact) => (
            <li key={fact} data-fade className="flex items-start gap-3">
              <Check aria-hidden="true" className="mt-1 size-[1.15rem] shrink-0 text-copper" />
              {fact}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

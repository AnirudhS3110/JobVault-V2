import { Globe, Lock, Users, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Audience, ExampleRecord } from "./records";

const AUDIENCE: Record<Audience, LucideIcon> = { public: Globe, community: Users, private: Lock };
const PADDING = "p-[clamp(1.1rem,3vw,2.25rem)] min-[75rem]:p-11";

function Detail({ name, className, children }: { name: string; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <dt className="text-[0.8125rem] font-medium text-muted">{name}</dt>
      <dd className="leading-[1.35] font-semibold min-[75rem]:text-[1.25rem]">{children}</dd>
    </div>
  );
}

/** One example job as its folder shows it: the shared job on the left, what is only yours on the right. */
export function JobRecord({ record }: { record: ExampleRecord }) {
  const Who = AUDIENCE[record.audience];
  return (
    <>
      <div className={PADDING}>
        <p className="text-[clamp(1.5rem,3.4vw,2.6rem)] leading-[1.15] font-semibold tracking-[-0.01em] min-[75rem]:text-[2.625rem]">
          {record.title}
        </p>
        <p className="mt-1.5 text-[clamp(1rem,1.6vw,1.25rem)] text-muted min-[75rem]:text-[1.375rem]">{record.company}</p>
        <dl className="mt-[clamp(1rem,3.5vh,2rem)] grid grid-cols-2 gap-x-6 gap-y-4 border-t border-rule pt-[clamp(1rem,3vh,1.5rem)] md:grid-cols-3">
          <Detail name="Pay">{record.pay}</Detail>
          <Detail name="Apply by">{record.applyBy}</Detail>
          <Detail name="Who can see the job" className="col-span-full md:col-span-1">
            <Who aria-hidden="true" className="mr-1.5 inline size-[1.15em] align-[-0.18em] text-copper" />
            {record.audienceName}
          </Detail>
          <Detail name="Skills" className="col-span-full">
            {record.skills.length === 0 ? (
              "Not stated"
            ) : (
              <span className="mt-1 flex flex-wrap gap-1.5 font-medium">
                {record.skills.map((skill) => (
                  <span key={skill} className="rounded-md bg-margin px-2 py-0.5 text-[0.8125rem]">{skill}</span>
                ))}
              </span>
            )}
          </Detail>
        </dl>
      </div>
      <div className={`bg-margin md:rounded-tr-lg ${PADDING}`}>
        <p className="flex items-center gap-2 text-[0.9375rem] font-semibold">
          <Lock aria-hidden="true" className="size-[1.15em] text-copper" />
          Your note
        </p>
        <p className="mt-3 max-w-104 text-[clamp(1.0625rem,1.6vw,1.25rem)] min-[75rem]:text-[1.5rem]">{record.note}</p>
        <p className="mt-4 text-[0.875rem] text-muted">Your status and note are private, even when the job is shared.</p>
      </div>
    </>
  );
}

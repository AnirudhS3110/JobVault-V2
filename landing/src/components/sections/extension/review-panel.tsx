import { Globe, Lock, Users } from "lucide-react";
import type { ReactNode } from "react";

const AUDIENCES = [
  { name: "Public", icon: Globe, chosen: false },
  { name: "Community", icon: Users, chosen: false },
  { name: "Private", icon: Lock, chosen: true },
];

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-2 grid gap-0.5">
      <span className="text-xs font-medium text-muted">{label}</span>
      {children}
    </div>
  );
}

function Value({ label, value }: { label: string; value: string }) {
  return (
    <Field label={label}>
      <span className="min-h-8 rounded-md border border-input-rule px-2 py-1">{value}</span>
    </Field>
  );
}

/** A picture of the Pending posts review on the website, filled with the first example post. */
export function ReviewPanel() {
  return (
    <div className="w-full max-w-94 rounded-xl border border-rule bg-margin p-2.5">
      <p className="flex items-baseline justify-between gap-4 px-1 pt-0.5 pb-2 text-sm font-semibold">
        Pending posts <span className="font-normal text-muted">Sent 3. Reviewing 1 of 3</span>
      </p>
      <div className="rounded-[0.6rem] border border-rule bg-sheet p-4 text-sm">
        <p className="mb-2.5 text-[0.8125rem] text-muted">AI filled in these details. Check each one.</p>
        <Value label="Job title" value="Backend Intern" />
        <div className="grid grid-cols-2 gap-2">
          <Value label="Company" value="Tilegrid Labs" />
          <Value label="Location" value="Bengaluru" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Value label="Stipend" value="₹30,000/month" />
          <Value label="Apply by" value="10 Jan 2027" />
        </div>
        <Field label="Skills">
          <span className="flex flex-wrap gap-1.5">
            {["Node.js", "MongoDB"].map((skill) => (
              <span key={skill} className="rounded-md bg-margin px-2 py-0.5 text-[0.8125rem]">{skill}</span>
            ))}
          </span>
        </Field>
        <Field label="Who can see it">
          <span className="grid grid-cols-3 divide-x divide-input-rule overflow-hidden rounded-[0.45rem] border border-input-rule text-center font-medium">
            {AUDIENCES.map(({ name, icon: Icon, chosen }) => (
              <span key={name} className={`flex items-center justify-center gap-1 px-1 py-1.5 ${chosen ? "bg-copper text-on-copper" : ""}`}>
                <Icon aria-hidden="true" className="size-4 max-[23.5rem]:hidden" />
                {name}
              </span>
            ))}
          </span>
        </Field>
        <span className="mt-3 block rounded-[0.45rem] bg-copper p-2 text-center font-semibold text-on-copper">Add job</span>
      </div>
    </div>
  );
}

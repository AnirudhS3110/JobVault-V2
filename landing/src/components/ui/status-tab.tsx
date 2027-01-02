import { Bookmark, CircleSlash, ClipboardCheck, MessagesSquare, Send, Trophy, Undo2, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export type Status = "Saved" | "Applied" | "Assessment" | "Interview" | "Offer" | "Rejected" | "Withdrawn";

/** The colours belong to the statuses and are not used as decoration. */
export const STATUS: Record<Status, { icon: LucideIcon; className: string }> = {
  Saved: { icon: Bookmark, className: "bg-saved text-saved-text border-saved-foot" },
  Applied: { icon: Send, className: "bg-applied text-applied-text border-applied-foot" },
  Assessment: { icon: ClipboardCheck, className: "bg-assessment text-assessment-text border-assessment-foot" },
  Interview: { icon: MessagesSquare, className: "bg-interview text-interview-text border-interview-foot" },
  Offer: { icon: Trophy, className: "bg-offer text-offer-text border-offer-foot" },
  Rejected: { icon: CircleSlash, className: "bg-rejected text-rejected-text border-rejected-foot" },
  Withdrawn: { icon: Undo2, className: "bg-withdrawn text-withdrawn-text border-withdrawn-foot" },
};

/** The file-folder tab that shows a status, always with its icon and name. */
export function StatusTab({ status, children, className }: { status: Status; children?: ReactNode; className?: string }) {
  const { icon: Icon, className: colours } = STATUS[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-t-[0.4rem] rounded-b-[2px] border-b-2 px-2.5 py-[0.2rem] text-[0.8125rem] leading-[1.4] font-medium whitespace-nowrap ${colours} ${className ?? ""}`}>
      <Icon aria-hidden="true" className="size-[0.95rem] shrink-0" />
      {status}
      {children}
    </span>
  );
}

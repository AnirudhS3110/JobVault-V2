import { Check } from "lucide-react";
import { LogoMark } from "@/components/ui/logo-mark";
import styles from "./demo.module.css";
import { COLLECTABLE, type HiringPost, type Role } from "./posts";

/* A picture of extension/src/panel/panel.tsx. Its buttons are spans: nothing here can be pressed.
   Below 60rem it is a compact bar that shows one row, until the posts are ticked for sending. */

const FONT = "font-[system-ui,-apple-system,'Segoe_UI',sans-serif] text-[0.8125rem] leading-[1.45]";
const BUTTON = "inline-block rounded-[0.45rem] border border-rule bg-sheet px-2.5 py-1";
const PRIMARY = "inline-block rounded-[0.45rem] border border-copper bg-copper px-2.5 py-1 font-semibold text-on-copper";
const PILL = "rounded-full border px-2 py-0.5 text-xs";
const WIDE_ONLY = "max-[60rem]:hidden";
/** Left out in a short window, so that all three rows still fit. */
const TALL_ONLY = "[@media(max-height:44rem)]:hidden";
/** In the order of the extension's list of roles. */
const ROLES: Role[] = ["Software Developer", "Testing"];

function ExtensionIcon({ count, className }: { count: number; className: string }) {
  return (
    <span aria-hidden="true" className={`relative grid shrink-0 place-items-center rounded-md bg-vault ${className}`}>
      <LogoMark dark className="size-5" />
      {count > 0 ? (
        <span className="absolute -right-2 -bottom-1.5 h-4.5 min-w-4.5 rounded-full border border-margin bg-ink px-1 text-center text-[0.6875rem] leading-4 font-bold text-paper">
          {count}
        </span>
      ) : null}
    </span>
  );
}

function Filter({ label, options }: { label: string; options: string[] }) {
  return (
    <div className={`flex flex-wrap items-center gap-1 ${WIDE_ONLY}`}>
      <span className="basis-full text-xs text-muted">{label}</span>
      <span className={`${PILL} border-copper bg-copper text-on-copper`}>All</span>
      {options.map((option) => (
        <span key={option} className={`${PILL} border-rule bg-sheet`}>{option}</span>
      ))}
    </div>
  );
}

interface RowProps { post: HiringPost; shown: boolean; ticked: boolean; compactHidden: boolean }

function Row({ post, shown, ticked, compactHidden }: RowProps) {
  return (
    <li
      className={`flex gap-2 border-b border-rule px-2.5 py-2 last:border-b-0 ${styles.row} ${shown ? "" : "translate-y-2.5 opacity-0"} ${compactHidden ? WIDE_ONLY : ""}`}
    >
      <span
        aria-hidden="true"
        className={`mt-0.5 grid size-3.5 shrink-0 place-items-center rounded-[0.2rem] border-[1.5px] ${styles.box} ${ticked ? "border-copper bg-copper text-on-copper" : "border-input-rule text-transparent"}`}
      >
        <Check className="size-3" strokeWidth={3.5} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-muted">Post by {post.author}</span>
        <span className="line-clamp-2">{post.lines.join(" ")}</span>
        <span className={`block text-xs text-copper ${WIDE_ONLY} ${TALL_ONLY}`}>Open post</span>
      </span>
      <span aria-hidden="true" className="text-base leading-none text-muted">×</span>
    </li>
  );
}

/** The role buttons with their counts. A role without a post has no button. */
function roleOptions(posts: HiringPost[]): string[] {
  return ROLES.flatMap((role) => {
    const count = posts.filter((post) => post.role === role).length;
    return count > 0 ? [`${role} (${count})`] : [];
  });
}

export function SidePanel({ count, sending }: { count: number; sending: boolean }) {
  const collected = COLLECTABLE.slice(0, count);
  const ticked = sending ? count : 0;
  return (
    <div className="rounded-xl border border-rule bg-margin p-2.5 max-[60rem]:rounded-b-none max-[60rem]:border-b-0 max-[60rem]:p-2">
      <div aria-hidden="true" className={`flex items-center gap-2 px-1 pt-0.5 pb-2.5 ${WIDE_ONLY}`}>
        <span className="h-7 flex-1 rounded-full border border-rule bg-sheet" />
        <ExtensionIcon count={count} className="size-8" />
      </div>
      <div
        className={`flex flex-col gap-2.5 rounded-[0.6rem] border border-rule bg-paper p-3 max-[60rem]:gap-1.5 max-[60rem]:px-2.5 max-[60rem]:py-2 min-[60rem]:h-[min(36rem,calc(100vh-var(--head)-6.5rem))] min-[60rem]:overflow-hidden ${FONT}`}
      >
        <div className={`flex items-center justify-between ${WIDE_ONLY}`}>
          <b className="text-base">JobVault</b>
          <span className={BUTTON}>Stop scan</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-3">
            <ExtensionIcon count={count} className="size-7 min-[60rem]:hidden" />
            <span className="text-muted tabular-nums">{count} collected</span>
          </span>
          <span className={BUTTON}>Select all</span>
        </div>
        {/* Kept in place while nothing is collected, so that the list does not jump. */}
        <div className={`contents ${count === 0 ? "*:invisible" : ""}`}>
          <Filter label="Website" options={[`LinkedIn (${count})`]} />
          <Filter label="Role" options={roleOptions(collected)} />
        </div>
        <div data-list className="relative min-h-0 overflow-hidden rounded-lg border border-rule bg-sheet min-[60rem]:flex-1">
          <ul>
            {COLLECTABLE.map((post, i) => (
              <Row
                key={post.author}
                post={post}
                shown={i < count}
                ticked={sending}
                compactHidden={!sending && i !== Math.max(0, count - 1)}
              />
            ))}
          </ul>
          {count === 0 ? (
            <p className="absolute inset-0 grid place-content-center px-6 text-center text-muted">
              Scanning. Jobs you come across appear here.
            </p>
          ) : null}
        </div>
        <div className={`flex gap-2 ${sending ? "" : WIDE_ONLY}`}>
          <span className={`flex-1 text-center ${PRIMARY} ${ticked === 0 ? "opacity-55" : ""}`}>Send {ticked} to JobVault</span>
          <span className={BUTTON}>Clear list</span>
        </div>
        <div className={`${WIDE_ONLY} ${TALL_ONLY}`}>
          <span className={BUTTON}>Open Pending posts</span>
        </div>
      </div>
    </div>
  );
}

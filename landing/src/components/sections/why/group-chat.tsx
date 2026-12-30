import type { Ref } from "react";

interface Entry {
  /** Scroll progress at which it arrives. */
  at: number;
  text: string;
  /** No sender means a day divider. */
  from?: string;
  link?: string;
}

const CHAT: Entry[] = [
  { at: 0, text: "Monday" },
  { at: 0.06, from: "Arjun", text: "Found this internship, looks good", link: "careers.tilegrid.example/jobs/142" },
  { at: 0.2, from: "You", text: "Nice, I'll apply tonight" },
  { at: 0.34, from: "Riya", text: "Who has the DBMS notes?" },
  { at: 0.46, from: "Dev", text: "Match at 6?" },
  { at: 0.66, text: "Two weeks later" },
  { at: 0.78, from: "You", text: "Does anyone still have that internship link?" },
];

/** How many entries have arrived, plus 10 while the first conversation has sunk out of sight. */
export function chatStep(p: number): number {
  const arrived = CHAT.filter((entry) => p >= entry.at).length;
  return arrived + (p > 0.58 && p < 0.95 ? 10 : 0);
}

function bubble({ from }: Entry): string {
  if (!from) return "justify-self-center py-[0.35rem] text-[0.8125rem] text-vault-ink";
  const side = from === "You"
    ? "origin-bottom-right justify-self-end rounded-[0.9rem_0.2rem_0.9rem_0.9rem] bg-margin"
    : "origin-bottom-left rounded-[0.2rem_0.9rem_0.9rem_0.9rem] bg-sheet";
  return `max-w-[88%] px-[0.95rem] py-[0.65rem] text-[0.9375rem] leading-[1.45] wrap-anywhere text-ink ${side}`;
}

export function GroupChat({ step, ref }: { step: number; ref: Ref<HTMLElement> }) {
  const arrived = step % 10;
  const sunk = step >= 10;
  return (
    <figure ref={ref} className="min-w-0 overflow-hidden rounded-xl bg-vault-chat">
      <figcaption className="bg-vault-chat-bar px-5 py-3 text-[0.9375rem] font-medium text-vault-ink">A group chat you may recognise</figcaption>
      <ol className="grid justify-items-start gap-[0.6rem] px-5 pt-3 pb-6">
        {CHAT.map((entry, i) => {
          const state = i >= arrived ? "translate-y-[0.8rem] scale-[0.96] opacity-0" : sunk && i < 5 ? "opacity-30" : "";
          return (
            <li key={entry.text} className={`${bubble(entry)} ${state} moving:transition-[opacity,translate,scale] moving:duration-500 moving:ease-out-strong`}>
              {entry.from ? <b className="block text-[0.8125rem] font-semibold text-muted">{entry.from}</b> : null}
              {entry.text}
              {entry.link ? <span className="mt-[0.3rem] block font-semibold text-copper underline underline-offset-[0.2em]">{entry.link}</span> : null}
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

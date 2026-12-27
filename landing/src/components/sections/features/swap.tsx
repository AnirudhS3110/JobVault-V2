const word = "col-start-1 row-start-1 moving:transition-[opacity,translate] moving:ease-out-strong";

/** Two words in one place. Both take up room, so the button keeps its width when they change. */
export function Swap({ before, after, done }: { before: string; after: string; done: boolean }) {
  return (
    <span className="inline-grid justify-items-center">
      <span aria-hidden={done} className={`${word} ${done ? "-translate-y-[0.5em] opacity-0" : ""}`}>{before}</span>
      <span aria-hidden={!done} className={`${word} ${done ? "" : "translate-y-[0.5em] opacity-0"}`}>{after}</span>
    </span>
  );
}

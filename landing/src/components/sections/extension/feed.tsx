import { Check } from "lucide-react";
import styles from "./demo.module.css";
import { COLLECTABLE, FEED, isHiring, type FeedPost } from "./posts";

function Who({ post }: { post: FeedPost }) {
  return (
    <div className="mb-2.5 flex items-center gap-3">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-margin text-[0.9375rem] font-semibold text-muted">
        {post.initials}
      </span>
      <span>
        <b className="block leading-[1.3] font-semibold">{post.author}</b>
        <span className="block text-[0.8125rem] leading-[1.35] text-muted">{post.headline}</span>
      </span>
    </div>
  );
}

/** The example feed. `collected` is how many of its hiring posts are marked. */
export function Feed({ collected }: { collected: number }) {
  return (
    <ol aria-label="Example feed" className="flex max-w-140 flex-col gap-5">
      {FEED.map((post) => {
        const hiring = isHiring(post);
        const filed = hiring && COLLECTABLE.indexOf(post) < collected;
        const frame = !hiring
          ? "rounded-lg border border-rule text-muted"
          : `mt-6 rounded-r-lg rounded-bl-lg border-2 ${filed ? "border-copper" : "border-rule"} ${styles.post}`;
        return (
          <li key={post.author} data-hiring={hiring || undefined} className={`relative bg-sheet px-5 pt-4 pb-5 ${frame}`}>
            {hiring ? (
              <span
                data-mark
                className={`absolute bottom-full -left-0.5 inline-flex items-center gap-1.5 rounded-t-lg bg-copper px-3 py-1 text-[0.8125rem] font-semibold text-on-copper ${styles.mark} ${filed ? "" : "translate-y-2 opacity-0"}`}
              >
                <Check aria-hidden="true" className="size-4" />
                Collected
              </span>
            ) : null}
            <Who post={post} />
            {post.lines.map((line) => (
              <p key={line} className="not-first-of-type:mt-2">{line}</p>
            ))}
          </li>
        );
      })}
    </ol>
  );
}

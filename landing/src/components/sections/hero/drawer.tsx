"use client";

import { useState, type CSSProperties, type KeyboardEvent } from "react";
import { STATUS, StatusTab } from "@/components/ui/status-tab";
import styles from "./drawer.module.css";
import { JobRecord } from "./record";
import { RECORDS } from "./records";

const COUNT = RECORDS.length;

/** The folder a key moves to from folder `i`, or null when the key is not one of the tablist's. */
function target(key: string, i: number): number | null {
  if (key === "ArrowRight") return (i + 1) % COUNT;
  if (key === "ArrowLeft") return (i + COUNT - 1) % COUNT;
  if (key === "Home") return 0;
  if (key === "End") return COUNT - 1;
  return null;
}

/** The file drawer: the chosen folder comes to the front, the rest keep their order behind it. */
export function Drawer() {
  const [front, setFront] = useState(0);
  const depth = (i: number) => ({ "--d": (i - front + COUNT) % COUNT }) as CSSProperties;

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const to = target(event.key, i);
    if (to === null) return;
    event.preventDefault();
    setFront(to);
    const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("[role=tab]");
    tabs?.[to]?.focus();
  };

  return (
    <div className={styles.drawer}>
      <div role="tablist" aria-label="Example jobs by status" className={styles.tabs}>
        {RECORDS.map(({ status }, i) => {
          const { icon: Icon, className } = STATUS[status];
          return (
            <button
              key={status}
              type="button"
              role="tab"
              id={`drawer-tab-${status}`}
              aria-controls={`drawer-panel-${status}`}
              aria-selected={i === front}
              tabIndex={i === front ? 0 : -1}
              onClick={() => setFront(i)}
              onKeyDown={(event) => onKeyDown(event, i)}
              className={`${styles.tab} ${className}`}
              style={depth(i)}
            >
              <Icon aria-hidden="true" className="size-4 md:size-[1.1rem]" />
              {status}
            </button>
          );
        })}
      </div>
      <div className={styles.folders}>
        {RECORDS.map((record, i) => (
          <div
            key={record.status}
            className={`${styles.folder} ${STATUS[record.status].className} ${i === front ? styles.front : ""}`}
            style={depth(i)}
          >
            {/* Without scripts the tabs are gone, so every folder names itself. */}
            <StatusTab status={record.status} className="hidden! self-start noscript:inline-flex!" />
            <div
              role="tabpanel"
              id={`drawer-panel-${record.status}`}
              aria-labelledby={`drawer-tab-${record.status}`}
              className={`${styles.record} bg-sheet text-ink`}
            >
              <JobRecord record={record} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

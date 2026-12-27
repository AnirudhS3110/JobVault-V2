"use client";

import { useRef, type ReactNode } from "react";
import { StatusTab, type Status } from "@/components/ui/status-tab";
import { useSceneStep } from "@/lib/motion/use-scene";
import motion from "./motion.module.css";
import styles from "./tracker.module.css";

interface Job { title: string; company: string; pay: string; location: string; status: Status; deadline: string }

/** The first job is the one that moves along; the others stay put. */
const JOBS: [Job, ...Job[]] = [
  { title: "Backend Intern", company: "Tilegrid Labs", pay: "₹30,000/month", location: "Bengaluru", status: "Saved", deadline: "10 Jan 2027" },
  { title: "Data Analyst Intern", company: "Nimbu Analytics", pay: "₹20,000/month", location: "Remote", status: "Applied", deadline: "4 Jan 2027" },
  { title: "Frontend Developer Intern", company: "Saral Freight", pay: "₹25,000/month", location: "Bengaluru", status: "Assessment", deadline: "31 Dec 2026" },
  { title: "Graduate Engineer Trainee", company: "Orbit Motors", pay: "₹6 LPA", location: "Chennai", status: "Interview", deadline: "Not stated" },
  { title: "QA Engineer", company: "Kavach Health", pay: "Not stated", location: "Pune", status: "Offer", deadline: "Not stated" },
];

/** Counts before the first job moves. */
const COUNTS: [Status, number][] = [
  ["Saved", 2], ["Applied", 1], ["Assessment", 1], ["Interview", 1], ["Offer", 1], ["Rejected", 1], ["Withdrawn", 0],
];

const PATH: Status[] = ["Saved", "Applied", "Assessment", "Interview"];
const COLUMNS = ["Job position", "Company", "Pay", "Location", "Status", "Deadline"];

/** Tens: how far along the path the first job is. Units: 1 while it is on the move. */
function stepOf(p: number): number {
  const at = Math.min(PATH.length - 1, Math.floor(p * 4.4));
  return at * 10 + (p > 0.08 && p < 0.97 ? 1 : 0);
}

export function Tracker({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const step = useSceneStep(ref, stepOf);
  const current = PATH[Math.floor(step / 10)] ?? "Saved";
  const moving = step % 10 === 1;

  return (
    <div ref={ref} className="mt-[clamp(4rem,8vw,6rem)]">
      <ul aria-label="The seven statuses, with example counts" className="flex flex-wrap items-end gap-[0.35rem] px-3">
        {COUNTS.map(([status, base]) => {
          const count = base - Number(status === JOBS[0].status) + Number(status === current);
          const lifted = moving && status === current && current !== JOBS[0].status;
          return (
            <li key={status} className={`flex moving:transition-[translate] moving:duration-300 moving:ease-out-strong ${lifted ? "-translate-y-[0.35rem]" : ""}`}>
              <StatusTab status={status} className="px-[0.8rem]! py-[0.45rem]! text-sm!">
                <b className="ml-[0.2rem] tabular-nums">{count}</b>
              </StatusTab>
            </li>
          );
        })}
      </ul>
      <div className="rounded-[0.6rem] border border-rule bg-sheet">
        {/* The roles keep it a table for screen readers when phones stack the rows. */}
        <table role="table" className={styles.table}>
          <caption className="sr-only">Example tracker with five made-up job applications</caption>
          <thead role="rowgroup">
            <tr role="row">
              {COLUMNS.map((column) => <th key={column} role="columnheader" scope="col">{column}</th>)}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {JOBS.map((job, i) => {
              const status = i === 0 ? current : job.status;
              return (
                <tr key={job.title} role="row" className={`moving:transition-colors moving:duration-300 ${i === 0 && moving ? "bg-wash" : ""}`}>
                  <th role="rowheader" scope="row">{job.title}</th>
                  <td role="cell">{job.company}</td>
                  <td role="cell">{job.pay}</td>
                  <td role="cell">{job.location}</td>
                  <td role="cell" className={styles.status}>
                    <StatusTab key={status} status={status} className={i === 0 ? motion.flip : undefined} />
                  </td>
                  <td role="cell">{job.deadline}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {children}
    </div>
  );
}

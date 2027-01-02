"use client";

import { useRef, useState, type ReactNode } from "react";
import { STATUS, StatusTab, type Status } from "@/components/ui/status-tab";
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
  { title: "Product Design Intern", company: "Mitti Studio", pay: "₹18,000/month", location: "Remote", status: "Saved", deadline: "15 Jan 2027" },
  { title: "Support Engineer", company: "Lakshya Cloud", pay: "₹4.5 LPA", location: "Hyderabad", status: "Rejected", deadline: "Not stated" },
];

const STATUSES = Object.keys(STATUS) as Status[];

const PATH: Status[] = ["Saved", "Applied", "Assessment", "Interview"];
const COLUMNS = ["Job position", "Company", "Pay", "Location", "Status", "Deadline"];

const LIFT = "moving:transition-[translate] moving:duration-300 moving:ease-out-strong";
const TAB_BUTTON = "flex cursor-pointer hover:brightness-95 dark:hover:brightness-125";

/** Tens: how far along the path the first job is. Units: 1 while it is on the move. */
function stepOf(p: number): number {
  const at = Math.min(PATH.length - 1, Math.floor(p * 4.4));
  return at * 10 + (p > 0.08 && p < 0.97 ? 1 : 0);
}

export function Tracker({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const step = useSceneStep(ref, stepOf);
  // The status the visitor picked; as in the app, picking it again shows every job. The first job stops moving while one is picked, so no row changes under the pointer.
  const [picked, setPicked] = useState<{ status: Status; step: number } | null>(null);
  const shownStep = picked?.step ?? step;
  const current = PATH[Math.floor(shownStep / 10)] ?? "Saved";
  const moving = !picked && shownStep % 10 === 1;
  const jobs = JOBS.map((job, i) => (i === 0 ? { ...job, status: current } : job));
  const countOf = (status: Status) => jobs.filter((job) => job.status === status).length;
  // Rows that don't match stay in place unseen, below the ones that do: the table keeps its size and nothing jumps.
  const rows = picked
    ? [...jobs.filter((job) => job.status === picked.status), ...jobs.filter((job) => job.status !== picked.status)]
    : jobs;

  return (
    <div ref={ref} className="mt-[clamp(4rem,8vw,6rem)]">
      <ul aria-label="Show jobs by status" className="flex flex-wrap items-end gap-[0.35rem] px-3">
        {STATUSES.map((status) => {
          const pressed = picked?.status === status;
          const lifted = pressed || (moving && status === current && current !== JOBS[0].status);
          return (
            <li key={status} className={`flex ${LIFT} ${lifted ? "-translate-y-[0.35rem]" : ""}`}>
              <button type="button" aria-pressed={pressed} onClick={() => setPicked(pressed ? null : { status, step: shownStep })} className={TAB_BUTTON}>
                <StatusTab status={status} className="px-[0.8rem]! py-[0.45rem]! text-sm!">
                  <b className="ml-[0.2rem] tabular-nums">{countOf(status)}</b>
                </StatusTab>
              </button>
            </li>
          );
        })}
      </ul>
      <p role="status" className="sr-only">
        {picked ? `Showing ${countOf(picked.status)} of ${jobs.length} jobs: ${picked.status}` : ""}
      </p>
      <div className="relative rounded-[0.6rem] border border-rule bg-sheet">
        {/* The roles keep it a table for screen readers when phones stack the rows. */}
        <table role="table" className={styles.table}>
          <caption className="sr-only">Example tracker with seven made-up job applications</caption>
          <thead role="rowgroup">
            <tr role="row">
              {COLUMNS.map((column) => <th key={column} role="columnheader" scope="col">{column}</th>)}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((job) => {
              const isFirst = job.title === JOBS[0].title;
              const hidden = picked !== null && job.status !== picked.status;
              return (
                <tr key={job.title} role="row" className={`moving:transition-colors moving:duration-300 ${isFirst && moving ? "bg-wash" : ""} ${hidden ? styles.hidden : ""}`}>
                  <th role="rowheader" scope="row">{job.title}</th>
                  <td role="cell">{job.company}</td>
                  <td role="cell">{job.pay}</td>
                  <td role="cell">{job.location}</td>
                  <td role="cell" className={styles.status}>
                    <StatusTab key={job.status} status={job.status} className={isFirst && !picked ? motion.flip : undefined} />
                  </td>
                  <td role="cell">{job.deadline}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {picked && countOf(picked.status) === 0 && (
          <p className="absolute inset-0 grid place-items-center p-4 text-center text-muted">No {picked.status.toLowerCase()} jobs in this example.</p>
        )}
      </div>
      {children}
    </div>
  );
}

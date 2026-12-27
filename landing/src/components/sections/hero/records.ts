import type { Status } from "@/components/ui/status-tab";

export type Audience = "public" | "community" | "private";

/** Made-up example jobs, one for each folder of the drawer. */
export interface ExampleRecord {
  status: Extract<Status, "Saved" | "Applied" | "Assessment" | "Interview" | "Offer">;
  title: string;
  company: string;
  pay: string;
  applyBy: string;
  audience: Audience;
  audienceName: string;
  skills: string[];
  note: string;
}

export const RECORDS: ExampleRecord[] = [
  {
    status: "Saved", title: "Backend Intern", company: "Tilegrid Labs · Bengaluru, hybrid",
    pay: "₹30,000 a month", applyBy: "10 Jan 2027", audience: "public", audienceName: "Public",
    skills: ["Node.js", "MongoDB"], note: "Mention the MongoDB project from last semester.",
  },
  {
    status: "Applied", title: "Data Analyst Intern", company: "Nimbu Analytics · Remote",
    pay: "₹20,000 a month", applyBy: "4 Jan 2027", audience: "community", audienceName: "CSE batch of 2027",
    skills: [], note: "Applied on the company site. Follow up if there is no reply by Friday.",
  },
  {
    status: "Assessment", title: "Frontend Developer Intern", company: "Saral Freight · Indiranagar, Bengaluru",
    pay: "₹25,000 a month", applyBy: "31 Dec 2026", audience: "private", audienceName: "Only you",
    skills: ["React", "TypeScript"], note: "React coding task. Send it by 30 December.",
  },
  {
    status: "Interview", title: "Graduate Engineer Trainee", company: "Orbit Motors · Chennai",
    pay: "₹6 LPA", applyBy: "Not stated", audience: "community", audienceName: "CSE batch of 2027",
    skills: [], note: "Second round is on video. Read the project report again.",
  },
  {
    status: "Offer", title: "QA Engineer", company: "Kavach Health · Pune or remote",
    pay: "Not stated", applyBy: "Not stated", audience: "public", audienceName: "Public",
    skills: [], note: "Ask about the pay and the start date before saying yes.",
  },
];

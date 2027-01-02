/** The diagram and the nine steps of "How it works". Coordinates are the approved drawing's, in a 1040 by 540 box. */

export type Path = "link" | "ext";

export const STEP_COUNT = 9;
export const VIEW_BOX = "0 0 1040 540";

export const PATHS: { id: Path; tab: string; label: string; description: string }[] = [
  {
    id: "link",
    tab: "Paste a link",
    label: "Link:",
    description:
      "Diagram of the pasted link path. 1: the web app sends the link to the API. 2: the API saves a task in MongoDB Atlas. " +
      "3: it puts the task id in the Redis queue. 4: the extraction worker, a separate process, takes the id. " +
      "5: the worker opens the job page in Playwright and Chromium through a guarded proxy. 6: Gemini reads the page. " +
      "7: the worker saves a draft in MongoDB Atlas. 8: progress reaches the web app by Server-Sent Events. " +
      "9: you confirm in the web app, and only then does the API create the job.",
  },
  {
    id: "ext",
    tab: "Extension",
    label: "Extension:",
    description:
      "Diagram of the browser extension path. 1: the extension sends up to 10 posts or jobs to the API. 2: the API saves a task for each in MongoDB Atlas. " +
      "3: it puts the task ids in the Redis queue. 4: the extraction worker, a separate process, takes an id. " +
      "5: the worker reads the captured text, and opens the job page only when that text is missing or cut off. " +
      "6: Gemini reads it. 7: the worker saves a draft in MongoDB Atlas. 8: Pending posts in the web app refreshes itself. " +
      "9: you confirm in the web app, and only then does the API create the job.",
  },
];

export interface DiagramNode {
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  titleY: number;
  /** Distance of the text from the left edge of the box. */
  pad: number;
  subs: { text: string; y: number }[];
  /** Smaller boxes inside the node, 228 by 34. */
  inner?: { text: string; y: number }[];
  /** The path on which this node takes no part, or usually none. */
  dimOn?: Path;
  dashedWhenDim?: boolean;
}

export const NODES: DiagramNode[] = [
  { x: 30, y: 50, width: 200, height: 80, pad: 16, title: "Browser extension", titleY: 84, subs: [{ text: "Chrome and Brave", y: 108 }], dimOn: "link" },
  { x: 30, y: 236, width: 200, height: 80, pad: 16, title: "Web app", titleY: 270, subs: [{ text: "React", y: 294 }] },
  { x: 330, y: 160, width: 180, height: 106, pad: 16, title: "API", titleY: 200, subs: [{ text: "Express", y: 224 }, { text: "creates jobs", y: 244 }] },
  { x: 330, y: 20, width: 180, height: 80, pad: 16, title: "MongoDB Atlas", titleY: 54, subs: [{ text: "tasks, drafts, jobs", y: 78 }] },
  { x: 600, y: 174, width: 220, height: 78, pad: 16, title: "Redis queue", titleY: 208, subs: [{ text: "BullMQ, task ids only", y: 232 }] },
  {
    x: 560, y: 370, width: 260, height: 150, pad: 16, title: "Extraction worker", titleY: 398, subs: [{ text: "a separate process", y: 418 }],
    inner: [{ text: "Playwright + Chromium", y: 430 }, { text: "Guarded proxy", y: 472 }],
  },
  { x: 880, y: 400, width: 140, height: 80, pad: 14, title: "Job page", titleY: 434, subs: [{ text: "on the web", y: 458 }], dimOn: "ext", dashedWhenDim: true },
  { x: 290, y: 410, width: 200, height: 80, pad: 16, title: "Gemini", titleY: 444, subs: [{ text: "with your own key", y: 468 }] },
];

export interface DiagramEdge {
  d: string;
  /** A route edge is part of the walk; the others only show that a connection exists. */
  route: boolean;
  dashed?: boolean;
  noArrow?: boolean;
  only?: Path;
  /** The step, on each path, at which the edge lights up and carries the dot. */
  step?: Partial<Record<Path, number>>;
}

export const EDGES: DiagramEdge[] = [
  { d: "M230 90H262V190H329", route: false, only: "link" },
  // The web app sends the link (step 1) and, on both paths, your confirmation; the dot takes it for the extension's step 9.
  { d: "M230 270H262V213H329", route: true, step: { link: 1, ext: 9 } },
  { d: "M420 160V101", route: true, step: { link: 2, ext: 2 } },
  { d: "M510 213H599", route: true, step: { link: 3, ext: 3 } },
  { d: "M710 252V369", route: true, step: { link: 4, ext: 4 } },
  { d: "M560 450H491", route: true, step: { link: 6, ext: 6 } },
  { d: "M820 390H852V60H511", route: true, step: { link: 7, ext: 7 } },
  { d: "M370 266V340H130V316", route: true, dashed: true, step: { link: 8, ext: 8 } },
  { d: "M820 440H879", route: true, only: "link", step: { link: 5 } },
  { d: "M230 90H262V190H329", route: true, only: "ext", step: { ext: 1 } },
  { d: "M820 440H879", route: false, dashed: true, noArrow: true, only: "ext" },
];

export const EDGE_LABELS: { x: number; y: number; lines: string[]; only?: Path }[] = [
  { x: 134, y: 364, lines: ["progress: Server-Sent Events"], only: "link" },
  { x: 134, y: 364, lines: ["Pending posts refreshes itself"], only: "ext" },
  { x: 30, y: 152, lines: ["up to 10 in one request"], only: "ext" },
  { x: 866, y: 200, lines: ["draft saved"] },
  { x: 866, y: 510, lines: ["opened only if text", "is missing or cut off"], only: "ext" },
];

/** The numbered circles. `below` ones are drawn before the dot, so it passes over them. */
export const NUMBERS: { n: number; at: Record<Path, [number, number]>; below?: boolean }[] = [
  { n: 1, at: { link: [296, 213], ext: [262, 140] }, below: true },
  { n: 5, at: { link: [866, 440], ext: [560, 370] }, below: true },
  { n: 8, at: { link: [250, 340], ext: [250, 340] }, below: true },
  { n: 9, at: { link: [262, 243], ext: [262, 243] } },
  { n: 2, at: { link: [420, 130], ext: [420, 130] } },
  { n: 3, at: { link: [552, 213], ext: [552, 213] } },
  { n: 4, at: { link: [710, 310], ext: [710, 310] } },
  { n: 6, at: { link: [525, 450], ext: [525, 450] } },
  { n: 7, at: { link: [852, 236], ext: [852, 236] } },
];

export interface Step {
  /** Who hands over to whom, in order. */
  nodes: string[];
  /** One text for both paths, or one for each. Written to follow the path's label. */
  text: string | Record<Path, string>;
}

export const STEPS: Step[] = [
  {
    nodes: ["Web app (React) or extension", "API (Express)"],
    text: { link: "you paste a job link in the web app.", ext: "you press Send; up to 10 posts or jobs go in one request." },
  },
  { nodes: ["API (Express)", "MongoDB Atlas"], text: "The API validates the request and saves a task." },
  { nodes: ["API (Express)", "Redis queue (BullMQ)"], text: "It puts the task id in the queue and answers at once." },
  { nodes: ["Redis queue (BullMQ)", "Extraction worker"], text: "The worker takes the id and checks the task again, and any address before opening it." },
  {
    nodes: ["Worker", "job page or captured text"],
    text: {
      link: "the worker opens the page in Playwright and Chromium, through a guarded proxy.",
      ext: "it reads the text your browser captured. It opens the page only when that text is missing or cut off.",
    },
  },
  { nodes: ["Worker", "Gemini"], text: "Gemini reads it. Code drops any detail it copied that isn't in the text." },
  { nodes: ["Worker", "MongoDB Atlas"], text: "The worker saves a draft. It never creates jobs." },
  {
    nodes: ["API (Express)", "web app"],
    text: { link: "progress reaches the browser by Server-Sent Events.", ext: "Pending posts refreshes itself." },
  },
  { nodes: ["You", "API (Express)", "MongoDB Atlas"], text: "You review and confirm. Only then does the API create the job." },
];

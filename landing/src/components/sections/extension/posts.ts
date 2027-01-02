/** A made-up feed. The hiring posts carry the role the extension's rules give them (extension/src/panel/roles.ts). */
export type Role = "Software Developer" | "Testing";

export interface FeedPost {
  author: string;
  initials: string;
  headline: string;
  lines: string[];
}
export interface HiringPost extends FeedPost { role: Role }

export function isHiring(post: FeedPost | HiringPost): post is HiringPost {
  return "role" in post;
}

export const FEED: (FeedPost | HiringPost)[] = [
  {
    author: "Kabir Menon", initials: "KM", headline: "Final year, ECE · 2h",
    lines: ["Last semester exam done. I am going to sleep until placement season."],
  },
  {
    author: "Meera Nair", initials: "MN", headline: "Talent partner, Tilegrid Labs · 3h", role: "Software Developer",
    lines: ["We're hiring a Backend Intern in Bengaluru (hybrid). Node.js and MongoDB.", "₹30,000 a month, 6 months. Apply by 10 January."],
  },
  {
    author: "Sneha Das", initials: "SD", headline: "Design student · 4h",
    lines: ["Our team came second at the campus hackathon. Thank you to everyone who stayed up with us, and to whoever brought the samosas."],
  },
  {
    author: "Farhan Sheikh", initials: "FS", headline: "Engineering lead, Kavach Health · 5h", role: "Testing",
    lines: ["Looking for a QA Engineer, 0 to 1 years, Pune or remote. Freshers welcome.", "Send your resume to hiring@kavach.example"],
  },
  {
    author: "Priya Raman", initials: "PR", headline: "Founder, Saral Freight · 8h", role: "Software Developer",
    lines: ["Frontend Developer Intern wanted at Saral Freight, Indiranagar, Bengaluru. React and TypeScript.", "₹25,000 a month. Link to apply in the comments."],
  },
];

export const COLLECTABLE: HiringPost[] = FEED.filter(isHiring);

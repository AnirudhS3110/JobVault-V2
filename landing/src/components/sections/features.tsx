import type { ReactNode } from "react";
import { CommunityStack } from "./features/community-stack";
import { ContactExample } from "./features/contact-example";
import { FilterExample } from "./features/filter-example";
import { LinkExample } from "./features/link-example";
import { PhoneExample } from "./features/phone-example";
import { ScoreExample } from "./features/score-example";
import { Tracker } from "./features/tracker";
import { VisibilityExample } from "./features/visibility-example";

interface Entry { title: string; text: string; example: ReactNode }

/** Each has a row of its own, with room around it. */
const MAIN: Entry[] = [
  {
    title: "Add a job from its link",
    text: "Paste the link. JobVault reads the page with your Gemini key and fills in the details for you to check. You can also type a job in by hand.",
    example: <LinkExample />,
  },
  {
    title: "Explore public jobs",
    text: "Search by keyword, then narrow by work mode, location, pay, skills, website and more.",
    example: <FilterExample />,
  },
  {
    title: "See which jobs suit you",
    text: "Set your preferences and add a resume if you like. The For you page scores jobs with your Gemini key, and only you see the results.",
    example: <ScoreExample />,
  },
];

/** The smaller ones share one row at the end. */
const MORE: Entry[] = [
  {
    title: "You choose who sees a job",
    text: "Pick one for each job you add.",
    example: <VisibilityExample />,
  },
  {
    title: "HR contacts",
    text: "Emails and phone numbers written in job posts, listed by company. Tap to copy.",
    example: <ContactExample />,
  },
  {
    title: "On your phone",
    text: "Install JobVault from the browser menu. On Android, share a link to it and the Add job page opens.",
    example: <PhoneExample />,
  },
];

const COMMUNITY_TEXT = [
  "Send one invite link. People ask to join and an admin or moderator approves them. A number shows what's new.",
  "Share a job once and everyone inside can see it, search for it and save it to their own tracker.",
  "Pick moderators to help you run it, and decide who can share: everyone, or only you and the moderators.",
];

export function Features() {
  return (
    <section id="features" aria-labelledby="features-title" className="py-[clamp(4rem,9vw,7.5rem)]">
      <div className="wrap">
        <h2 id="features-title" data-fade className="text-[length:clamp(2rem,4.6vw,3.25rem)]">Share, track and find jobs</h2>
        <p data-fade className="mt-4 max-w-[38rem] text-[1.15rem] text-muted">
          Instead of a spreadsheet of applications and links lost in a group chat.
        </p>

        {/* The raised block on top makes it a folder. */}
        <div className="relative mt-[clamp(4rem,8vw,6rem)] grid gap-10 rounded-[0_1rem_1rem_1rem] bg-wash p-[clamp(1.25rem,4vw,3rem)] before:absolute before:bottom-full before:left-0 before:h-5 before:w-44 before:rounded-t-xl before:bg-wash min-[56rem]:grid-cols-[5fr_6fr] min-[56rem]:items-center min-[56rem]:gap-16">
          <div className="min-w-0">
            <h3 data-fade className="text-[length:clamp(1.75rem,3vw,2.4rem)]">Communities for your batch, club or friends</h3>
            {COMMUNITY_TEXT.map((text) => <p key={text} data-fade className="mt-[0.9rem] max-w-[30rem]">{text}</p>)}
          </div>
          <CommunityStack />
        </div>

        <Tracker>
          <p data-fade className="mt-4 max-w-[40rem] text-muted">
            <strong>Tracker.</strong> Search and sort every column, filter by status, change several rows at once, and keep
            private notes on each application.
          </p>
        </Tracker>

        <div className="mt-[clamp(6rem,12vw,10rem)] grid gap-[clamp(5rem,11vw,9rem)]">
          {MAIN.map((entry, i) => (
            // The example changes sides from row to row; the text always comes first in reading order.
            <div key={entry.title} className={`grid grid-cols-[minmax(0,1fr)] gap-8 min-[56rem]:items-center min-[56rem]:gap-24 ${i % 2 ? "min-[56rem]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]" : "min-[56rem]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"}`}>
              <div className={i % 2 ? "min-[56rem]:order-last" : ""}>
                <h3 data-fade className="text-[length:clamp(1.75rem,3vw,2.4rem)]">{entry.title}</h3>
                <p data-fade className="mt-4 max-w-[30rem] text-muted">{entry.text}</p>
              </div>
              {entry.example}
            </div>
          ))}
        </div>

        <div className="mt-[clamp(5rem,11vw,9rem)] grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-14 border-t border-rule pt-[clamp(3rem,5vw,4rem)] min-[72rem]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.15fr)]">
          {MORE.map((entry) => (
            <div key={entry.title} className="grid grid-cols-[minmax(0,1fr)] content-start gap-6 min-[48rem]:max-[71.99rem]:grid-cols-2 min-[48rem]:max-[71.99rem]:gap-16">
              <div className="min-[72rem]:min-h-28">
                <h3 data-fade className="text-[1.375rem]">{entry.title}</h3>
                <p data-fade className="mt-2 text-muted">{entry.text}</p>
              </div>
              {entry.example}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

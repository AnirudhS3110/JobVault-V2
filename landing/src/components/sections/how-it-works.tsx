import { Route } from "./how-it-works/route";
import { StepList } from "./how-it-works/step-list";

const REASONS = [
  {
    title: "The worker is separate from the API",
    text: "A slow or crashing page can't hold up anyone's requests. Redis carries task ids between them, and MongoDB stores the tasks and drafts.",
  },
  {
    title: "Private addresses are blocked at every hop",
    text: "The address is checked on arrival, again before the worker opens it and on every redirect. The proxy connects only to a public address it has checked.",
  },
  {
    title: "Server-Sent Events, not WebSockets",
    text: "Progress only flows from server to browser, so plain HTTP is enough and the same sign-in checks apply. If the stream drops, the page asks again.",
  },
  {
    title: "A shared job and your application are separate",
    text: "Many people can save one job. Your status and notes never show on it.",
  },
];

export function HowItWorks() {
  return (
    <section id="how" aria-labelledby="how-title" className="on-dark bg-night py-[clamp(4rem,9vw,7.5rem)] text-night-ink">
      <div className="wrap">
        <h2 id="how-title" data-fade className="text-[clamp(2rem,4.6vw,3.25rem)]">How it works</h2>
        <p data-fade className="mt-4 max-w-[38rem] text-[1.15rem] text-night-muted">
          You send a link or a post. JobVault reads it and prepares a draft for you to check. It is added only after you confirm.
        </p>
        <p data-fade className="mt-3 max-w-[38rem] text-[0.9375rem] text-night-muted/85">
          For the curious: the API never opens a web page. It saves a task, queues its id and answers at once. A separate worker does the slow reading.
        </p>

        <Route>
          <StepList />
        </Route>

        <h3 data-fade className="mt-16 font-sans text-base font-semibold tracking-normal">Why it is built this way</h3>
        <ul className="mt-4 grid gap-x-16 md:grid-cols-2">
          {REASONS.map((reason) => (
            <li key={reason.title} className="border-t border-night-rule pt-6 pb-8">
              <h4 data-fade className="text-[1.2rem]">{reason.title}</h4>
              <p data-fade className="mt-[0.4rem] max-w-lg text-night-muted">{reason.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

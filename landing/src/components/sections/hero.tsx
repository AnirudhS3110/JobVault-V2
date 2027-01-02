import { SignInLink } from "@/components/ui/sign-in-link";
import { Drawer } from "./hero/drawer";

export function Hero() {
  return (
    <section
      aria-labelledby="hero-title"
      className="on-dark flex min-h-[min(calc(100vh-var(--head)),46rem)] flex-col overflow-hidden bg-vault pt-[clamp(1.5rem,5vh,3.5rem)] text-vault-ink"
    >
      <div className="wrap flex w-full flex-1 flex-col">
        <div className="min-[75rem]:grid min-[75rem]:grid-cols-[max-content_minmax(0,21rem)] min-[75rem]:items-center min-[75rem]:justify-between min-[75rem]:gap-12">
          <h1
            id="hero-title"
            data-fade="out"
            className="text-[clamp(2.6rem,min(7.4vw,11vh),5.75rem)] leading-[1.02] tracking-[-0.03em] min-[75rem]:text-[clamp(4.5rem,10vh,5.5rem)]"
          >
            <span className="block min-[75rem]:whitespace-nowrap">Not just</span>{" "}
            <span className="block min-[75rem]:whitespace-nowrap">a job tracker.</span>
          </h1>
          <div className="mt-[clamp(0.75rem,2.5vh,1.5rem)] flex flex-wrap items-center gap-x-10 gap-y-4 min-[75rem]:mt-0 min-[75rem]:grid min-[75rem]:gap-5">
            <div className="max-w-lg">
              <p data-fade="out" className="text-[clamp(1.0625rem,1.6vw,1.25rem)] text-vault-muted">
                Save every job you find, share it with your friends, and follow your own application from Saved to an answer. All in one place.
              </p>
              <p data-fade="out" className="mt-2 text-[0.9375rem] text-vault-muted">
                For students and early-career job seekers.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <SignInLink look="onDark" large />
              <a href="#how" className="inline-flex min-h-11 items-center font-semibold text-white underline underline-offset-4">
                See how it works
              </a>
            </div>
          </div>
        </div>
        <Drawer />
      </div>
    </section>
  );
}

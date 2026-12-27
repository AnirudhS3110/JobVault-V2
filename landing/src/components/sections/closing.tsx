import { SignInLink } from "@/components/ui/sign-in-link";
import { Reel } from "./closing/reel";

export function Closing() {
  return (
    <section aria-labelledby="closing-title" className="on-dark bg-close py-[clamp(4.5rem,10vw,8rem)] text-white">
      <div className="wrap min-[60rem]:grid min-[60rem]:grid-cols-[7fr_5fr] min-[60rem]:items-center min-[60rem]:gap-16">
        <div className="min-w-0">
          <h2 id="closing-title" data-fade className="max-w-[14ch] text-[length:clamp(2.5rem,7vw,5rem)]">
            Keep the next one you scroll past.
          </h2>
          <p data-fade className="mt-5 mb-8 max-w-[34rem] text-[1.15rem] text-close-muted">
            Sign in with Google, then get the extension. Add a Gemini key when you want JobVault to read posts and links for you.
          </p>
          <SignInLink look="onCopper" large />
        </div>
        <Reel />
      </div>
    </section>
  );
}

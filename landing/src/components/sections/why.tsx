import { WhyScene } from "./why/why-scene";

export function Why() {
  return (
    <WhyScene>
      <div className="min-w-0">
        <h2 id="why-title" data-fade className="text-[length:clamp(2rem,4.6vw,3.25rem)]">Why I built this</h2>
        <p data-fade className="mt-7 max-w-[24em] font-serif text-[length:clamp(1.5rem,2.7vw,2.1rem)] leading-[1.3] font-semibold tracking-[-0.01em] text-vault-ink">
          We&apos;d find an internship on LinkedIn or some website, share it with friends on WhatsApp, and then forget about it.
        </p>
        <p data-fade className="mt-[1.1rem] max-w-[34rem] text-lg text-vault-muted">
          Nothing was organised. The link sat in the chat, and the chat moved on.
        </p>
        <p data-fade className="mt-[1.1rem] max-w-[34rem] text-lg text-vault-muted">
          I wanted tracking jobs and sharing them with friends to happen in one place. So in JobVault you make a community
          with your friends and share jobs there. Bookmark one you like and it goes into your own tracker.
        </p>
      </div>
    </WhyScene>
  );
}

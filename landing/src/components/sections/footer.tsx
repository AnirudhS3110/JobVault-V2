import { LogoMark } from "@/components/ui/logo-mark";

export function Footer() {
  return (
    <footer className="pt-8 pb-10 text-[0.9375rem] text-muted">
      <div className="wrap flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
        <span className="inline-flex min-h-11 items-center gap-2 font-serif text-[1.1rem] font-semibold text-ink">
          <LogoMark className="size-[1.4rem] shrink-0" />
          JobVault
        </span>
        <span className="max-w-[48rem]">Not affiliated with LinkedIn, WhatsApp or any other website named here. People, companies and posts shown here are made up.</span>
      </div>
    </footer>
  );
}

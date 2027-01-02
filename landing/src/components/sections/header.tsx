import { LogoMark } from "@/components/ui/logo-mark";
import { SignInLink } from "@/components/ui/sign-in-link";
import { ThemeToggle } from "@/components/ui/theme-toggle";

const SECTIONS = [
  { href: "#extension", label: "Extension" },
  { href: "#why", label: "Why" },
  { href: "#features", label: "Features" },
  { href: "#how", label: "How it works" },
];

export function Header() {
  return (
    <header className="on-dark sticky top-0 z-40 h-(--head) bg-vault text-vault-ink">
      <div className="wrap flex h-full items-center gap-3 sm:gap-4">
        <a href="#main" className="inline-flex min-h-11 items-center gap-2 font-serif text-[1.3rem] font-semibold">
          <LogoMark dark className="size-7" />
          JobVault
        </a>
        <nav aria-label="Sections" className="ml-auto hidden gap-1 sm:flex">
          {SECTIONS.map(({ href, label }) => (
            <a key={href} href={href} className="inline-flex min-h-11 items-center px-3 text-[0.9375rem] font-medium hover:underline">
              {label}
            </a>
          ))}
        </nav>
        <ThemeToggle className="ml-auto sm:ml-0" />
        <SignInLink look="onDark" />
      </div>
    </header>
  );
}

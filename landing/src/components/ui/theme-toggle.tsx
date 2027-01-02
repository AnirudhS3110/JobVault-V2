"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect } from "react";
import { DARK_QUERY, storedTheme, storeTheme, type Theme } from "@/lib/theme";

function show(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

const ICON = "col-start-1 row-start-1 size-5 motion-safe:transition-[opacity,rotate,scale] motion-safe:duration-300";

/**
 * Moon on the light page, sun on the dark one: the icon is where a click leads. CSS swaps them, so the server does not
 * need to know the theme. Without scripts the button could do nothing and is hidden.
 */
export function ThemeToggle({ className = "" }: { className?: string }) {
  useEffect(() => {
    const system = window.matchMedia(DARK_QUERY);
    const follow = () => { if (!storedTheme()) show(system.matches ? "dark" : "light"); };
    system.addEventListener("change", follow);
    return () => system.removeEventListener("change", follow);
  }, []);

  function toggle() {
    const next: Theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    show(next);
    storeTheme(next);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Switch between light and dark"
      title="Switch between light and dark"
      className={`grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg hover:bg-vault-rule/40 [@media(scripting:none)]:hidden ${className}`}
    >
      <Moon aria-hidden="true" className={`${ICON} dark:scale-50 dark:-rotate-90 dark:opacity-0`} />
      <Sun aria-hidden="true" className={`${ICON} scale-50 rotate-90 opacity-0 dark:scale-100 dark:rotate-0 dark:opacity-100`} />
    </button>
  );
}

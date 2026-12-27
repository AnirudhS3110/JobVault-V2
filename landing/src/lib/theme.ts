/** The theme is `data-theme` on <html>. A visitor who has not chosen gets the system's setting. */
export type Theme = "light" | "dark";

export const THEME_KEY = "jobvault.theme";
export const DARK_QUERY = "(prefers-color-scheme: dark)";

/** Runs in <head>. Storage can be blocked; then the system's setting counts. */
export const THEME_SCRIPT = `(function(){var t;try{t=localStorage.getItem("${THEME_KEY}")}catch(e){}
if(t!=="light"&&t!=="dark")t=matchMedia("${DARK_QUERY}").matches?"dark":"light";
document.documentElement.dataset.theme=t})()`;

export function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

export function storeTheme(theme: Theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Blocked storage: the choice lasts until the page is loaded again.
  }
}

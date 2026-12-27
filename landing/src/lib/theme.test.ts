import { afterEach, expect, it, vi } from "vitest";
import { THEME_SCRIPT } from "./theme";

afterEach(() => vi.unstubAllGlobals());

/** Runs the head script as a browser would, and returns the theme it chose. */
function themeFor(saved: () => string | null, systemDark: boolean): string | undefined {
  const dataset: { theme?: string } = {};
  vi.stubGlobal("localStorage", { getItem: saved });
  vi.stubGlobal("matchMedia", () => ({ matches: systemDark }));
  vi.stubGlobal("document", { documentElement: { dataset } });
  new Function(THEME_SCRIPT)();
  return dataset.theme;
}

it("uses the saved choice before the system's setting", () => {
  expect(themeFor(() => "light", true)).toBe("light");
  expect(themeFor(() => "dark", false)).toBe("dark");
});
it("follows the system without a valid or readable choice", () => {
  expect(themeFor(() => null, true)).toBe("dark");
  expect(themeFor(() => "blue", false)).toBe("light");
  expect(themeFor(() => { throw new Error("blocked"); }, true)).toBe("dark");
});

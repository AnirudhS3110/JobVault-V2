/** Addresses the page links to. Set them in Vercel (see README.md); the defaults are for development. */
const DEV_APP_URL = "http://localhost:5173";
const DEV_SITE_URL = "http://localhost:3000";

/** An address without a trailing slash. A wrong value stops the build instead of shipping a dead button. */
export function readUrl(name: string, value: string | undefined, fallback: string, deployed: boolean): string {
  if (!value) {
    if (deployed) throw new Error(`${name} is not set. Add it to the Vercel project's environment variables.`);
    return fallback;
  }
  const url = new URL(value);
  if (url.protocol !== "https:" && (deployed || url.protocol !== "http:")) throw new Error(`${name} must be an https address.`);
  return url.origin;
}

const deployed = process.env.VERCEL_ENV === "production";

/** Where the JobVault app runs, API included. */
export const APP_URL = readUrl("NEXT_PUBLIC_APP_URL", process.env.NEXT_PUBLIC_APP_URL, DEV_APP_URL, deployed);
/** Where this page runs, for canonical links, the sitemap and shared previews. */
export const SITE_URL = readUrl("NEXT_PUBLIC_SITE_URL", process.env.NEXT_PUBLIC_SITE_URL, DEV_SITE_URL, deployed);

/** Starts Google sign-in at once: the API answers with a redirect to Google. It does not pass the app's /login page. */
export const SIGN_IN_URL = `${APP_URL}/api/auth/google`;

export const TITLE = "JobVault: save jobs, share them and track applications";
/** Shown under the title in search results, which cut it off at about 160 characters. */
export const DESCRIPTION =
  "Save internships and jobs from LinkedIn and other sites, share them with friends in communities, and track every application from Saved to Offer.";

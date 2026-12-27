# JobVault landing page

One static page that explains JobVault. Next.js, Tailwind CSS and TypeScript. It has no database and no secrets, and it
uses nothing outside this folder.

## Develop

Requirements: Node.js 24.

```sh
cd landing
npm ci
cp .env.example .env.local
npm run dev        # http://localhost:3000
npm test
npm run lint
npm run typecheck
npm run build
```

## Deploy to Vercel

1. In Vercel, import this repository and set **Root Directory** to `landing`. Vercel finds Next.js by itself.
2. Add the environment variables for Production. The build stops if one is missing.

   | Name | Example |
   |---|---|
   | `NEXT_PUBLIC_APP_URL` | `https://jobvault.example.com` (where the app runs) |
   | `NEXT_PUBLIC_SITE_URL` | `https://www.example.com` (where this page runs) |
   | `GOOGLE_SITE_VERIFICATION` | optional, from Google Search Console |

3. Add the domain under **Domains**, and create the DNS record Vercel shows.
4. After a change of a variable, deploy again: the addresses are built into the page.
5. In Google Search Console, add the site and submit `https://<site>/sitemap.xml`.

## Sign in

The buttons link to `<NEXT_PUBLIC_APP_URL>/api/auth/google`, which answers with a redirect to Google. Afterwards the
person is in the app. Only a failed sign-in shows the app's own `/login` page.

## Motion

Everything below the opening moves with the scroll position (`src/lib/motion`). The server renders the finished
picture, so search engines, visitors without scripts and visitors who turned motion off get the complete page.

## Decisions

- **In this repository, in its own folder.** Vercel can deploy one folder, and the page stays next to the design, the
  logo and the code it describes. It imports nothing from outside, so it can still move to its own repository.
- **Sign in skips the app's login page** (owner's choice). The API's own address starts Google sign-in, so nothing
  changed in the app or the server.
- **The approved design** is `docs/design/landing/copper.html`. The page differs from it where the extension had
  changed (a side panel, every website) and where a review found a mistake.
- **Light and dark:** the button in the header switches, and the choice is remembered in the browser. Until then the
  page follows the system. The header, the opening, "Why I built this" and "How it works" are dark in both.
- **Copy:** the page never says that JobVault applies to jobs or adds them without review, and it has no user numbers.

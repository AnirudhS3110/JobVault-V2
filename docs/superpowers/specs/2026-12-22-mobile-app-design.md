# JobVault as a phone app: design and plan

Approved by the user on 2026-12-22. Android comes first; iPhone gets whatever its browser allows.

## Why

People find jobs in the LinkedIn app. Saving one should be: Share, JobVault, extract. On a phone the menu should be in reach of the thumb.

## Not included

Offline use, a service worker, push notifications, app stores, an Apple Shortcut, backend changes. Screens of 1024 px and wider keep the sidebar.

## Approaches considered

- **Installable web app with a share target (chosen):** one codebase; the app appears in Android's Share menu.
- Native wrapper (Capacitor): would also reach the iPhone Share menu, but needs stores, signing and a second release process.
- Paste only: works everywhere, but misses the point on Android. Kept as the way in for iPhone.

No service worker: Chromium no longer needs one to install an app, and one that caches pages would add stale-version bugs.

## Part A: navigation, profile, tracker

Below 1024 px (`SIDEBAR_QUERY`), the drawer goes away.

1. `layouts/mobile-nav.tsx`: three round, fixed buttons, `z-30` (below sheets and dialogs, which are `z-50`), at least 48 px, offset by `env(safe-area-inset-*)`.
   - **Add job:** bottom right, solid primary, link to `/jobs/new`, name "Add job". Not shown on `/jobs/new` itself.
   - **Profile:** bottom left, the user's avatar, link to `/profile`, name "Profile".
   - **Menu:** directly above Profile. Hamburger when closed, X when open, with a short transition. Names: `openNavigationLabel(count)` when closed, "Close navigation" when open. `aria-expanded`, `aria-controls`. The new-jobs bubble shows while closed.
2. Open menu: `<nav aria-label="Main">` directly after the menu button in the DOM, with the 7 pages (NAV_ITEMS without Add job) as round icon links stacked above the button. Buttons are translucent (`bg-background/60` or so, `backdrop-blur`, border). A small name on a similar pill stands beside each icon and is part of the same link. The current page is marked by `aria-current` and colour. Communities keeps its bubble and `newJobsLabel`. If the screen is too short (landscape), the stack scrolls.
3. It closes on: the X, choosing a page (even the current one), a tap outside (a full-screen, faint backdrop), Escape (focus returns to the menu button), any route change, and growing to 1024 px. After a route change focus belongs to the page heading (`use-focus-on-navigation`), so it must not be pulled back.
4. All three hide while the on-screen keyboard is open: a hook on `window.visualViewport` (`innerHeight - height * scale > 150`), safe where `visualViewport` is missing (jsdom).
5. `Topbar`: only the wordmark, no menu button, respects the top safe area.
6. `<main>`'s content gets enough bottom padding below 1024 px that the last control on a page can scroll clear of the buttons (two stacked buttons plus the safe area).
7. Toasts appear at `top-center` below 1024 px, so they never cover Add job.
8. Profile gets an "App settings" section after the account card, at every width: Theme (Light, Dark, System radios) and Sign out (`useTheme`, `useLogout`). The desktop user menu is unchanged.
9. Tracker below 768 px: a list of cards instead of the wide table. Each card has the tick box, title link, company, status badge, location, salary, saved, closing and applied dates (only those that exist) and the status menu, and keeps `data-application`, `data-landed`, `aria-busy`. A labelled "Sort by" select replaces the header buttons and covers both directions. Selection, bulk actions, moving and removing work as in the table. Share logic; do not copy it.
10. Remove code nothing uses any more (`SidebarContent`'s `onNavigate`, the shell's drawer state).

## Part B: installing, sharing, pasting

1. `public/manifest.webmanifest`: `id` and `start_url` "/", `scope` "/", `display` "standalone", name and short name JobVault, colours from `index.html`, icons, a shortcut to `/jobs/new`, and
   `share_target: { action: "/share", method: "GET", params: { title: "title", text: "text", url: "url" } }`.
2. PNG icons in `public/icons/` made from `favicon.svg`: 192, 512, maskable 512 (full-bleed teal, drawing inside the central 80%), apple-touch 180 (no transparency). Generate them once with `server/node_modules/sharp`; no new dependency.
3. `index.html`: manifest link, apple-touch-icon, `apple-mobile-web-app-title`, `viewport-fit=cover`.
4. `/share` route (inside `ProtectedRoute`): finds the link in the shared fields and replaces itself with `/jobs/new?link=<encoded>`. LinkedIn may put the link inside `text`, so: `url` if it is an http(s) address, else the first http(s) address in `url`, `text`, `title`, without trailing punctuation. Must pass `isPlainHttpUrl` and `JOB_LIMITS.url`. With no link it goes to `/jobs/new`, which says that nothing usable was shared.
5. `/jobs/new?link=<url>` fills the link box. **It never starts extracting:** another site could open that address, so the person must press the button. An unusable `link` is ignored. The link survives a reload, and saving a Gemini key first.
6. Signed out: the shared link is kept in `sessionStorage` until sign-in and then opened once, in the same way and with the same care as `pending-invite.ts` (only a checked link is stored and read back, never a path). If both exist, the most recent wins.
7. "Paste link" button beside the link box when `navigator.clipboard.readText` exists: finds the link in the copied text with the same function as `/share`, fills the box, and says so plainly when there is no link or access is refused.
8. `features/install/`: `beforeinstallprompt` is captured from `main.tsx` (it fires before Profile's code loads). `InstallAppSection`, "Install app" on Profile: a button when the browser offers installing; otherwise short steps for iPhone/iPad (Share, Add to Home Screen) or for other browsers (browser menu, Install app). Says that sharing from other apps works on Android after installing. Renders nothing when already running installed.

## Who does what

Two DeepSeek agents work at the same time in one checkout. Files that only one may edit:

- **A:** `layouts/*`, `features/applications/*`, `features/profile/*`, `components/shared/toaster.tsx`, their tests, and other tests that used the drawer.
- **B:** `public/*`, `index.html`, `main.tsx`, `app/routes.tsx`, `features/auth/*`, `features/extraction/*`, `features/install/*`, `lib/*`, their tests.

B exports `InstallAppSection` from `@/features/install/install-app-section`; the orchestrator adds it to Profile. Then one agent checks every page in a real browser at phone sizes, the orchestrator reviews and fixes, and the documents are updated.

## Done when

Type check, lint, all tests and the build pass; every page has no sideways page scroll at 360 and 390 px in both themes; nothing is stuck under the buttons; the share address fills the box without starting extraction. Sharing from a real phone needs an HTTPS deployment, so it stays an open check.

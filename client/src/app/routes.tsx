import { Navigate, type RouteObject } from 'react-router-dom'
import { loadPage } from '@/app/load-page'
import { NotFoundPage } from '@/app/pages/not-found-page'
import type { RouteHandle } from '@/app/route-handle'
import { ProtectedRoute, PublicOnlyRoute } from '@/features/auth/route-guards'
import { SessionSplash } from '@/features/auth/session-splash'
import { AppShell } from '@/layouts/app-shell'
import { PublicLayout } from '@/layouts/public-layout'
import { RootLayout } from '@/layouts/root-layout'
import { SiteLayout } from '@/layouts/site-layout'

// Development only: the shared building blocks in every state. The import() sits inside the DEV check, so
// the production build contains neither the route nor the page (checked by searching dist/).
const developmentRoutes: RouteObject[] = import.meta.env.DEV
  ? [
      {
        path: 'dev/components',
        handle: { title: 'Components' } satisfies RouteHandle,
        lazy: async () => {
          const { ComponentsGalleryPage } = await import('@/app/pages/components-gallery-page')
          return { Component: ComponentsGalleryPage }
        },
      },
    ]
  : []

// Each stage adds its own routes here, and only routes that exist (no placeholder pages).
// Pages for signed-in users go inside the AppShell under ProtectedRoute, and their nav item goes in
// layouts/nav-items.ts; /login is for visitors only.
//
// Every page is loaded on demand (`lazy: loadPage(...)`, docs/DECISIONS.md V1), so a new page is added the same way
// and never imported at the top of this file. The `handle` stays here, not in the page, so titles need no chunk.
// The layouts, the route guards and the 404 page are small and used by every visit, so they are in the first download.
export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    // Until the first page's code has arrived the router renders nothing; this fills the gap with the same
    // screen the route guards show next, so the first load never flashes a blank page.
    HydrateFallback: SessionSplash,
    children: [
      {
        element: <PublicOnlyRoute />,
        children: [
          {
            element: <PublicLayout />,
            children: [{ path: 'login', handle: { title: 'Sign in' } satisfies RouteHandle, lazy: loadPage(() => import('@/features/auth/login-page'), 'LoginPage') }],
          },
        ],
      },
      {
        element: <ProtectedRoute />,
        children: [
          // Android's share sheet lands here; the page forwards a usable link to /jobs/new.
          { path: 'share', handle: { title: 'Add job' } satisfies RouteHandle, lazy: loadPage(() => import('@/features/extraction/share-page'), 'SharePage') },
          {
            element: <AppShell />,
            children: [
              // Home is the tracker. `/` stays an address because sign-in, invites and shared links all return to it.
              { index: true, handle: { title: 'Tracker' } satisfies RouteHandle, element: <Navigate to="/tracker" replace /> },
              { path: 'explore', handle: { title: 'Explore jobs', wide: true } satisfies RouteHandle, lazy: loadPage(() => import('@/features/jobs/explore-page'), 'ExplorePage') },
              { path: 'for-you', handle: { title: 'For you' } satisfies RouteHandle, lazy: loadPage(() => import('@/features/matches/for-you-page'), 'ForYouPage') },
              // `jobs/new` is a static segment, so it wins over `jobs/:id` (and "new" is not a job id anyway).
              { path: 'jobs/new', handle: { title: 'Add job' } satisfies RouteHandle, lazy: loadPage(() => import('@/features/extraction/add-job-page'), 'AddJobPage') },
              // A job's own title is not known when the route matches, so every job page shares one title.
              { path: 'jobs/:id', handle: { title: 'Job' } satisfies RouteHandle, lazy: loadPage(() => import('@/features/jobs/job-detail-page'), 'JobDetailPage') },
              { path: 'tracker', handle: { title: 'Tracker', wide: true } satisfies RouteHandle, lazy: loadPage(() => import('@/features/applications/tracker-page'), 'TrackerPage') },
              { path: 'contributions', handle: { title: 'My contributions' } satisfies RouteHandle, lazy: loadPage(() => import('@/features/contributions/contributions-page'), 'ContributionsPage') },
              { path: 'pending', handle: { title: 'Pending posts' } satisfies RouteHandle, lazy: loadPage(() => import('@/features/pending/pending-page'), 'PendingPage') },
              // Reached from Pending posts, so it has no navigation item.
              { path: 'extension', handle: { title: 'Get the extension' } satisfies RouteHandle, lazy: loadPage(() => import('@/features/extension/extension-page'), 'ExtensionPage') },
              { path: 'communities', handle: { title: 'Communities' } satisfies RouteHandle, lazy: loadPage(() => import('@/features/communities/communities-page'), 'CommunitiesPage') },
              { path: 'communities/:id', handle: { title: 'Community' } satisfies RouteHandle, lazy: loadPage(() => import('@/features/communities/community-page'), 'CommunityPage') },
              { path: 'contacts', handle: { title: 'HR contacts' } satisfies RouteHandle, lazy: loadPage(() => import('@/features/contacts/contacts-page'), 'ContactsPage') },
              // Where an invite link leads. A visitor signs in first and is brought back (features/auth/route-guards.tsx).
              { path: 'invite/:code', handle: { title: 'Invitation' } satisfies RouteHandle, lazy: loadPage(() => import('@/features/communities/invite-page'), 'InvitePage') },
              // Reached from the user menu, so it has no navigation item.
              { path: 'profile', handle: { title: 'Profile' } satisfies RouteHandle, lazy: loadPage(() => import('@/features/profile/profile-page'), 'ProfilePage') },
              { path: 'contributions/:id/edit', handle: { title: 'Edit job' } satisfies RouteHandle, lazy: loadPage(() => import('@/features/contributions/edit-job-page'), 'EditJobPage') },
              ...developmentRoutes,
            ],
          },
        ],
      },
      { element: <SiteLayout />, children: [{ path: '*', handle: { title: 'Page not found' } satisfies RouteHandle, element: <NotFoundPage /> }] },
    ],
  },
]

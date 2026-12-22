import { useState } from 'react'
import { Outlet, useLocation, useMatches } from 'react-router-dom'
import { isWideRoute } from '@/app/route-handle'
import { CrashScreen } from '@/components/shared/crash-screen'
import { ErrorBoundary } from '@/components/shared/error-boundary'
import { useMediaQuery } from '@/hooks/use-media-query'
import { SIDEBAR_QUERY } from '@/layouts/breakpoints'
import { readStoredSidebar, storeSidebar, type SidebarMode } from '@/lib/sidebar'
import { cn } from '@/lib/utils'
import { MobileNav } from '@/layouts/mobile-nav'
import { SidebarContent } from '@/layouts/sidebar-content'
import { SkipLink } from '@/layouts/skip-link'
import { Topbar } from '@/layouts/topbar'

/**
 * The frame of every signed-in page. Wide screens get a fixed sidebar; narrower ones get a top bar and the
 * thumb-reachable mobile navigation. Only one of them is mounted, so there is one `nav` landmark at any width.
 */
export function AppShell() {
  const isWide = useMediaQuery(SIDEBAR_QUERY)
  const { pathname } = useLocation()
  const wideRoute = isWideRoute(useMatches())
  const [sidebar, setSidebar] = useState<SidebarMode>(() => readStoredSidebar())
  const collapsed = sidebar === 'collapsed'
  const toggleSidebar = () => {
    const next: SidebarMode = collapsed ? 'expanded' : 'collapsed'
    setSidebar(next)
    storeSidebar(next)
  }

  const page = (
    <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 outline-none">
      <div
        className={cn('mx-auto w-full px-4 py-6 sm:px-6 lg:px-10 lg:py-10', wideRoute ? 'max-w-[96rem]' : 'max-w-6xl')}
        // Below 1024 px the last control scrolls clear of the two stacked buttons and the phone's safe area.
        style={isWide ? undefined : { paddingBottom: 'calc(9rem + env(safe-area-inset-bottom, 0px))' }}
      >
        {/* A page that crashes is replaced here, so the sidebar and user menu stay usable. */}
        <ErrorBoundary resetKey={pathname} fallback={(reset) => <CrashScreen variant="page" onRetry={reset} />}>
          <Outlet />
        </ErrorBoundary>
      </div>
    </main>
  )

  if (isWide) {
    return (
      <div className="flex min-h-svh">
        <SkipLink />
        <aside
          data-collapsed={collapsed ? 'true' : undefined}
          className={cn(
            'sticky top-0 z-20 h-svh shrink-0 border-r border-sidebar-border transition-[width] duration-200 ease-out motion-reduce:transition-none',
            collapsed ? 'w-16' : 'w-60',
          )}
        >
          <SidebarContent collapsed={collapsed} onToggleCollapsed={toggleSidebar} />
        </aside>
        {page}
      </div>
    )
  }

  return (
    <>
      <SkipLink />
      <Topbar />
      {page}
      <MobileNav />
    </>
  )
}

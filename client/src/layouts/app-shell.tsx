import { useEffect, useRef, useState } from 'react'
import { Outlet, useLocation, useMatches } from 'react-router-dom'
import { isWideRoute } from '@/app/route-handle'
import { CrashScreen } from '@/components/shared/crash-screen'
import { ErrorBoundary } from '@/components/shared/error-boundary'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { useMediaQuery } from '@/hooks/use-media-query'
import { readStoredSidebar, storeSidebar, type SidebarMode } from '@/lib/sidebar'
import { cn } from '@/lib/utils'
import { SidebarContent } from '@/layouts/sidebar-content'
import { SkipLink } from '@/layouts/skip-link'
import { Topbar } from '@/layouts/topbar'

/** Width at which the fixed sidebar replaces the top bar and drawer (Tailwind's `lg`). */
const SIDEBAR_QUERY = '(min-width: 1024px)'

/**
 * The frame of every signed-in page. Wide screens get a fixed sidebar; narrower ones get a top bar and the
 * same sidebar as a drawer. Only one of them is mounted, so there is one `nav` landmark at any width.
 */
export function AppShell() {
  const isWide = useMediaQuery(SIDEBAR_QUERY)
  const { pathname } = useLocation()
  const wideRoute = isWideRoute(useMatches())
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [sidebar, setSidebar] = useState<SidebarMode>(() => readStoredSidebar())
  const collapsed = sidebar === 'collapsed'
  const toggleSidebar = () => {
    const next: SidebarMode = collapsed ? 'expanded' : 'collapsed'
    setSidebar(next)
    storeSidebar(next)
  }

  // A drawer left open while the window grows must not come back when it shrinks again. State is adjusted
  // during render (React's pattern for reacting to a changed value) rather than in an effect.
  const [wasWide, setWasWide] = useState(isWide)
  if (wasWide !== isWide) {
    setWasWide(isWide)
    if (isWide) setDrawerOpen(false)
  }

  // Any move to another page closes the drawer, not only a tap on a navigation row: the user menu inside it
  // links to the profile page too.
  const [lastPath, setLastPath] = useState(pathname)
  if (lastPath !== pathname) {
    setLastPath(pathname)
    setDrawerOpen(false)
  }

  // Radix returns focus to the menu button when the drawer closes. After a move to another page that would pull
  // focus off the new page's heading (use-focus-on-navigation), so it is skipped when the path has changed.
  // The handler is read when the drawer's content has already unmounted, so it would see the props of its last
  // render; the ref always holds the current values.
  const [openedAt, setOpenedAt] = useState(pathname)
  const current = useRef({ pathname, openedAt })
  useEffect(() => {
    current.current = { pathname, openedAt }
  })

  const page = (
    <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 outline-none">
      <div className={cn('mx-auto w-full px-4 py-6 sm:px-6 lg:px-10 lg:py-10', wideRoute ? 'max-w-[96rem]' : 'max-w-6xl')}>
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
    <Sheet
      open={drawerOpen}
      onOpenChange={(open) => {
        if (open) setOpenedAt(pathname)
        setDrawerOpen(open)
      }}
    >
      <SkipLink />
      <Topbar />
      <SheetContent
        side="left"
        className="w-72 max-w-[85vw] p-0"
        onCloseAutoFocus={(event) => {
          if (current.current.pathname !== current.current.openedAt) event.preventDefault()
        }}
      >
        <SheetTitle className="sr-only font-sans">Navigation</SheetTitle>
        <SheetDescription className="sr-only">Pages and your account</SheetDescription>
        <SidebarContent onNavigate={() => setDrawerOpen(false)} />
      </SheetContent>
      {page}
    </Sheet>
  )
}

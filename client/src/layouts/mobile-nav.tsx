import { Menu, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { CountBubble } from '@/components/shared/count-bubble'
import { UserAvatar } from '@/components/shared/user-avatar'
import { useAuthenticatedUser } from '@/features/auth/use-auth'
import { newJobsLabel } from '@/features/communities/communities-copy'
import { useNewJobs } from '@/features/communities/use-communities'
import { ADD_JOB, CLOSE_MENU, MORE_PAGES_LABEL, OPEN_MENU, PROFILE, QUICK_ACTIONS_LABEL } from '@/layouts/layout-copy'
import { BAR_NAV_ITEMS, MENU_NAV_ITEMS } from '@/layouts/nav-items'
import { useKeyboardOpen } from '@/layouts/use-keyboard-open'
import { cn } from '@/lib/utils'

const MENU_ID = 'mobile-menu'
const BOTTOM_WITH_SAFE_AREA = 'calc(0.75rem + env(safe-area-inset-bottom, 0px))'
const LEFT_WITH_SAFE_AREA = 'calc(0.75rem + env(safe-area-inset-left, 0px))'
const RIGHT_WITH_SAFE_AREA = 'calc(0.75rem + env(safe-area-inset-right, 0px))'

// The bar stands between the round buttons: their 3rem plus a 0.5rem gap further in.
const BAR_LEFT = 'calc(4.25rem + env(safe-area-inset-left, 0px))'
const BAR_RIGHT = 'calc(4.25rem + env(safe-area-inset-right, 0px))'

const ROUND_BUTTON =
  'relative inline-flex size-12 shrink-0 items-center justify-center rounded-full border shadow-sm backdrop-blur transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

/** The four main pages, always in view between Profile and Add job. */
function BottomBar({ newJobCount, besideAddJob }: { newJobCount: number; besideAddJob: boolean }) {
  return (
    <nav
      aria-label="Main"
      style={{ bottom: BOTTOM_WITH_SAFE_AREA, left: BAR_LEFT, right: besideAddJob ? BAR_RIGHT : RIGHT_WITH_SAFE_AREA }}
      className="fixed z-30 mx-auto h-12 max-w-md rounded-full border border-border bg-background/90 p-1 shadow-sm backdrop-blur"
    >
      <ul className="flex h-full">
        {BAR_NAV_ITEMS.map(({ label, to, icon: Icon }) => {
          const communityCount = to === '/communities' ? newJobCount : 0
          return (
            <li key={to} className="flex-auto">
              <NavLink
                to={to}
                className={({ isActive }) =>
                  cn(
                    'flex h-full flex-col items-center justify-center rounded-full px-1 text-[11px] leading-3 font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-[359px]:px-0 max-[359px]:text-[10px]',
                    isActive ? 'bg-primary/15 text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="relative">
                      <Icon aria-hidden="true" className={cn('size-5', isActive && 'text-primary')} />
                      <CountBubble
                        count={communityCount}
                        className="absolute -top-1 left-3 min-w-4 px-1 text-[10px] leading-4 ring-2 ring-background"
                      />
                    </span>
                    {label}
                    {communityCount > 0 && (
                      <>
                        {' '}
                        <span className="sr-only">{newJobsLabel(communityCount)}</span>
                      </>
                    )}
                  </>
                )}
              </NavLink>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/**
 * The navigation below 1024 px, in reach of the thumb: Profile (bottom left), a bar with the four main pages, and
 * Add job (bottom right). The menu button directly above Profile opens the remaining pages as round links above it.
 */
export function MobileNav() {
  const { pathname } = useLocation()
  const user = useAuthenticatedUser()
  const newJobs = useNewJobs()
  const newJobCount = newJobs.isError ? 0 : (newJobs.data?.total ?? 0)
  const keyboardOpen = useKeyboardOpen()
  const [open, setOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  // Any route change closes the menu. Focus is left to the new page heading (use-focus-on-navigation).
  const [lastPath, setLastPath] = useState(pathname)
  if (lastPath !== pathname) {
    setLastPath(pathname)
    setOpen(false)
  }

  // When the keyboard opens the whole navigation disappears; do not bring an old open menu back afterwards.
  const [wasHidden, setWasHidden] = useState(keyboardOpen)
  if (wasHidden !== keyboardOpen) {
    setWasHidden(keyboardOpen)
    if (keyboardOpen) setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      setOpen(false)
      menuButtonRef.current?.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  if (keyboardOpen) return null

  const showAddJob = pathname !== '/jobs/new'

  const closeAndFocusMenu = () => {
    setOpen(false)
    menuButtonRef.current?.focus()
  }

  const choosePage = (to: string) => {
    // A link to the page already shown changes no route, so focus has to come back to the menu button itself.
    if (pathname === to) closeAndFocusMenu()
    else setOpen(false)
  }

  return (
    <>
      {open && (
        <div
          aria-hidden="true"
          data-mobile-nav-backdrop=""
          onClick={closeAndFocusMenu}
          className="fixed inset-0 z-20 bg-foreground/10"
        />
      )}
      <BottomBar newJobCount={newJobCount} besideAddJob={showAddJob} />
      <aside
        aria-label={QUICK_ACTIONS_LABEL}
        style={{ bottom: BOTTOM_WITH_SAFE_AREA, left: LEFT_WITH_SAFE_AREA }}
        className="fixed z-30 flex flex-col-reverse items-start gap-3"
      >
        <Link
          to="/profile"
          aria-label={PROFILE}
          className={cn(ROUND_BUTTON, 'overflow-hidden border-border bg-background/60 hover:bg-background/80')}
        >
          <UserAvatar name={user.name} picture={user.profilePicture} />
        </Link>
        <button
          ref={menuButtonRef}
          type="button"
          aria-label={open ? CLOSE_MENU : OPEN_MENU}
          aria-expanded={open}
          aria-controls={MENU_ID}
          onClick={() => (open ? closeAndFocusMenu() : setOpen(true))}
          className={cn(ROUND_BUTTON, 'border-border bg-background/60 text-foreground hover:bg-background/80')}
        >
          <Menu
            aria-hidden="true"
            className={cn(
              'absolute size-5 transition-all duration-150 motion-reduce:transition-none',
              open ? '-rotate-90 scale-0 opacity-0' : 'rotate-0 scale-100 opacity-100',
            )}
          />
          <X
            aria-hidden="true"
            className={cn(
              'absolute size-5 transition-all duration-150 motion-reduce:transition-none',
              open ? 'rotate-0 scale-100 opacity-100' : 'rotate-90 scale-0 opacity-0',
            )}
          />
        </button>
        {open && (
          <nav id={MENU_ID} aria-label={MORE_PAGES_LABEL}>
            <ul className="flex flex-col gap-1.5">
              {MENU_NAV_ITEMS.map(({ label, to, icon: Icon }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    onClick={() => choosePage(to)}
                    className="group flex items-center gap-2 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    {({ isActive }) => {
                      const colours = isActive
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-background/80 text-foreground group-hover:bg-background/90'
                      return (
                        <>
                          <span className={cn(ROUND_BUTTON, colours)}>
                            <Icon aria-hidden="true" className="size-5" />
                          </span>
                          <span
                            className={cn(
                              'rounded-full border px-3 py-1 text-sm font-medium shadow-sm backdrop-blur transition-colors',
                              colours,
                            )}
                          >
                            {label}
                          </span>
                        </>
                      )
                    }}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        )}
        {showAddJob && (
          <Link
            to="/jobs/new"
            aria-label={ADD_JOB}
            style={{ bottom: BOTTOM_WITH_SAFE_AREA, right: RIGHT_WITH_SAFE_AREA }}
            className="fixed z-30 inline-flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md outline-none hover:bg-primary/90 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Plus aria-hidden="true" className="size-5" />
          </Link>
        )}
      </aside>
    </>
  )
}

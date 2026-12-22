import { Menu, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { CountBubble } from '@/components/shared/count-bubble'
import { UserAvatar } from '@/components/shared/user-avatar'
import { useAuthenticatedUser } from '@/features/auth/use-auth'
import { newJobsLabel, openNavigationLabel } from '@/features/communities/communities-copy'
import { useNewJobs } from '@/features/communities/use-communities'
import { ADD_JOB, CLOSE_NAVIGATION, PROFILE, QUICK_ACTIONS_LABEL } from '@/layouts/layout-copy'
import { PAGE_NAV_ITEMS } from '@/layouts/nav-items'
import { useKeyboardOpen } from '@/layouts/use-keyboard-open'
import { cn } from '@/lib/utils'

const NAV_ID = 'mobile-navigation'
const BOTTOM_WITH_SAFE_AREA = 'calc(1rem + env(safe-area-inset-bottom, 0px))'
const LEFT_WITH_SAFE_AREA = 'calc(1rem + env(safe-area-inset-left, 0px))'
const RIGHT_WITH_SAFE_AREA = 'calc(1rem + env(safe-area-inset-right, 0px))'

const ROUND_BUTTON =
  'relative inline-flex size-12 shrink-0 items-center justify-center rounded-full border shadow-sm backdrop-blur transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

/**
 * The three thumb-reachable actions on a phone: Add job (bottom right), Profile (bottom left) and the menu button
 * directly above Profile. Opening the menu reveals the seven pages as round links stacked above the button.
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
          aria-label={open ? CLOSE_NAVIGATION : openNavigationLabel(newJobCount)}
          aria-expanded={open}
          aria-controls={NAV_ID}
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
          {!open && newJobCount > 0 && (
            <CountBubble
              count={newJobCount}
              className="absolute top-0 right-0 min-w-4 px-1 text-[10px] leading-4 ring-2 ring-background"
            />
          )}
        </button>
        {open && (
          <nav
            id={NAV_ID}
            aria-label="Main"
            style={{ maxHeight: 'calc(100dvh - 9rem - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))' }}
            className="-m-1 flex flex-col overflow-y-auto overscroll-contain p-1"
          >
            {/* A phone on its side is too short for seven in a column, so they stand in two. */}
            <ul className="flex flex-col gap-1.5 [@media(max-height:32rem)]:grid [@media(max-height:32rem)]:grid-cols-2 [@media(max-height:32rem)]:gap-x-4">
              {PAGE_NAV_ITEMS.map(({ label, to, icon: Icon, end }) => {
                const communityCount = to === '/communities' ? newJobCount : 0
                return (
                  <li key={to}>
                    <NavLink
                      to={to}
                      end={end}
                      onClick={() => choosePage(to)}
                      className="group flex items-center gap-2 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      {({ isActive }) => (
                        <>
                          <span
                            className={cn(
                              ROUND_BUTTON,
                              isActive
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-border bg-background/80 text-foreground group-hover:bg-background/90',
                            )}
                          >
                            <Icon aria-hidden="true" className="size-5" />
                            {communityCount > 0 && (
                              <CountBubble
                                count={communityCount}
                                className="absolute -top-1 -right-1 min-w-4 px-1 text-[10px] leading-4 ring-2 ring-background"
                              />
                            )}
                          </span>
                          <span
                            className={cn(
                              'rounded-full border px-3 py-1 text-sm font-medium shadow-sm backdrop-blur transition-colors',
                              isActive
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-border bg-background/80 text-foreground group-hover:bg-background/90',
                            )}
                          >
                            {label}
                            {communityCount > 0 && (
                              <>
                                {' '}
                                <span className="sr-only">{newJobsLabel(communityCount)}</span>
                              </>
                            )}
                          </span>
                        </>
                      )}
                    </NavLink>
                  </li>
                )
              })}
            </ul>
          </nav>
        )}
        {pathname !== '/jobs/new' && (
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

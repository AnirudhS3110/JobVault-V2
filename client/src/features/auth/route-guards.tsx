import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { AuthErrorScreen } from '@/features/auth/auth-error-screen'
import { SessionSplash } from '@/features/auth/session-splash'
import { useAuth } from '@/features/auth/use-auth'
import {
  forgetInvite,
  invitePath,
  pendingInvite,
  pendingInviteOrder,
  rememberInvite,
} from '@/features/communities/pending-invite'
import {
  forgetSharedLink,
  pendingSharedLink,
  pendingSharedLinkOrder,
  rememberSharedLink,
} from '@/features/extraction/pending-share'
import { addJobLinkFromSearch, addJobLinkPath, sharedLinkFromSearch } from '@/features/extraction/shared-link'

/** To the sign-in page, keeping the invite or shared job link the visitor asked for. */
function SignInFirst({ pathname, search }: { pathname: string; search: string }) {
  useEffect(() => {
    rememberInvite(pathname)
    const link =
      pathname === '/share'
        ? sharedLinkFromSearch(search)
        : pathname === '/jobs/new'
          ? addJobLinkFromSearch(search)
          : null
    if (link !== null) rememberSharedLink(link)
  }, [pathname, search])
  return <Navigate to="/login" replace />
}

/** Back to the invite that was opened before signing in, once. */
function ResumeInvite({ code }: { code: string }) {
  useEffect(() => {
    forgetInvite()
    // The most recent pending return wins; the older one must not open on a later visit.
    forgetSharedLink()
  }, [])
  return <Navigate to={invitePath(code)} replace />
}

/** Back to the shared job link that was opened before signing in, once. */
function ResumeSharedLink({ link }: { link: string }) {
  useEffect(() => {
    forgetSharedLink()
    forgetInvite()
  }, [])
  return <Navigate to={addJobLinkPath(link)} replace />
}

/**
 * Pages that need a signed-in user. A signed-out visitor goes to /login. The backend always sends the browser back
 * to CLIENT_URL after Google (docs/DECISIONS.md D7, N3), so there is no "return to the page you wanted", except for an
 * invite link or a shared job link, which are remembered and opened from the home page (AB8).
 */
export function ProtectedRoute() {
  const auth = useAuth()
  const { pathname, search } = useLocation()

  switch (auth.status) {
    case 'loading':
      return <SessionSplash />
    case 'error':
      return <AuthErrorScreen error={auth.error} onRetry={auth.retry} />
    case 'unauthenticated':
      return <SignInFirst pathname={pathname} search={search} />
    case 'authenticated': {
      if (pathname === '/') {
        const invite = pendingInvite()
        const link = pendingSharedLink()
        if (invite !== null && link !== null) {
          return pendingSharedLinkOrder() > pendingInviteOrder() ? (
            <ResumeSharedLink link={link} />
          ) : (
            <ResumeInvite code={invite} />
          )
        }
        if (link !== null) return <ResumeSharedLink link={link} />
        if (invite !== null) return <ResumeInvite code={invite} />
      }
      return <Outlet />
    }
  }
}

/** Pages only for visitors (the login page): a signed-in user goes home instead. */
export function PublicOnlyRoute() {
  const auth = useAuth()

  switch (auth.status) {
    case 'loading':
      return <SessionSplash />
    case 'error':
      return <AuthErrorScreen error={auth.error} onRetry={auth.retry} />
    case 'authenticated':
      return <Navigate to="/" replace />
    case 'unauthenticated':
      return <Outlet />
  }
}

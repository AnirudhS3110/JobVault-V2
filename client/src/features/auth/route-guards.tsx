import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { AuthErrorScreen } from '@/features/auth/auth-error-screen'
import { SessionSplash } from '@/features/auth/session-splash'
import { useAuth } from '@/features/auth/use-auth'
import { forgetInvite, invitePath, pendingInvite, rememberInvite } from '@/features/communities/pending-invite'

/** To the sign-in page, keeping the invite when that is the page the visitor wanted. */
function SignInFirst({ pathname }: { pathname: string }) {
  useEffect(() => rememberInvite(pathname), [pathname])
  return <Navigate to="/login" replace />
}

/** Back to the invite that was opened before signing in, once. */
function ResumeInvite({ code }: { code: string }) {
  useEffect(() => forgetInvite(), [])
  return <Navigate to={invitePath(code)} replace />
}

/**
 * Pages that need a signed-in user. A signed-out visitor goes to /login. The backend always sends the browser back
 * to CLIENT_URL after Google (docs/DECISIONS.md D7, N3), so there is no "return to the page you wanted", except for an
 * invite link, which is remembered and opened from the home page (AB8).
 */
export function ProtectedRoute() {
  const auth = useAuth()
  const { pathname } = useLocation()

  switch (auth.status) {
    case 'loading':
      return <SessionSplash />
    case 'error':
      return <AuthErrorScreen error={auth.error} onRetry={auth.retry} />
    case 'unauthenticated':
      return <SignInFirst pathname={pathname} />
    case 'authenticated': {
      const code = pathname === '/' ? pendingInvite() : null
      return code === null ? <Outlet /> : <ResumeInvite code={code} />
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

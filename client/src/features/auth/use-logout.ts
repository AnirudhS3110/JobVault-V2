import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { logoutRequest } from '@/features/auth/auth-api'
import { endSession } from '@/features/auth/session'
import { env } from '@/lib/env'
import { leaveTo } from '@/lib/leave-to'

/**
 * Signs out (`POST /api/auth/logout`). On success the user goes to the public website, or to /login when no
 * website is set. On failure the user stays signed in and is told, so the screen never lies about the session.
 */
export function useLogout() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: logoutRequest,
    onSuccess: () => {
      if (env.websiteUrl === null) {
        endSession(queryClient)
        return
      }
      // Ending the session at once would show /login until the website has loaded. It still has to end: the
      // browser can keep this page and show it again on Back.
      window.addEventListener('pagehide', () => endSession(queryClient), { once: true })
      leaveTo(env.websiteUrl)
    },
    onError: () => {
      toast.error('We couldn’t sign you out. Please try again.')
    },
  })
}

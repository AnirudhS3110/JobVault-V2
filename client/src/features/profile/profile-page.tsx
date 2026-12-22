import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { PageHeader } from '@/components/shared/page-header'
import { UserAvatar } from '@/components/shared/user-avatar'
import { AiKeySection } from '@/features/ai-key/ai-key-section'
import { useAuthenticatedUser } from '@/features/auth/use-auth'
import { InstallAppSection } from '@/features/install/install-app-section'
import { JobPreferencesSection } from '@/features/job-preferences/job-preferences-section'
import { AppSettingsSection } from '@/features/profile/app-settings-section'
import { MEMBER_SINCE, PROFILE_DESCRIPTION, PROFILE_TITLE, SOURCE_NOTE } from '@/features/profile/profile-copy'
import { formatDate } from '@/lib/format-date'

/**
 * Links such as `/profile#ai-key-title` bring the person to a section. Ordinary navigation still focuses the page
 * heading (use-focus-on-navigation); once that effect has run, focus moves to the section heading, waiting for it
 * when the section loads a little later.
 */
function useFocusOnHashHeading(): void {
  const { hash, pathname } = useLocation()
  useEffect(() => {
    if (pathname !== '/profile') return
    const id = hash.startsWith('#') ? hash.slice(1) : hash
    if (!id) return
    let cancelled = false
    let timer: number | undefined
    const tryFocus = (): boolean => {
      const target = document.getElementById(id)
      if (!target) return false
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
      target.focus()
      return true
    }
    const scheduleFocus = () => {
      if (cancelled) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (cancelled) return
        if (tryFocus()) observer.disconnect()
      }, 0)
    }
    const observer = new MutationObserver(scheduleFocus)
    if (tryFocus()) {
      scheduleFocus()
    } else {
      observer.observe(document.body, { childList: true, subtree: true })
    }
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      observer.disconnect()
    }
  }, [hash, pathname])
}

/**
 * The signed-in person's account, read-only (the API has nothing to edit), their job preferences and their own Gemini
 * key. The account is the session query that the whole app already holds, so there is no second request and no
 * loading state of its own: the route guard shows the session splash or error screen before this page mounts. Every
 * string is text.
 */
export function ProfilePage() {
  const user = useAuthenticatedUser()
  useFocusOnHashHeading()
  const memberSince = formatDate(user.createdAt)

  return (
    <>
      <PageHeader title={PROFILE_TITLE} description={PROFILE_DESCRIPTION} />
      <section aria-labelledby="profile-name" className="max-w-xl">
        {memberSince && (
          <p className="w-fit rounded-t-md rounded-b-[2px] border-b-2 border-primary bg-secondary px-3 py-1 text-xs font-medium text-secondary-foreground">
            {MEMBER_SINCE} {memberSince}
          </p>
        )}
        <div className="rounded-lg rounded-tl-none border border-t-2 border-t-primary bg-card p-6 text-card-foreground">
          <div className="flex items-center gap-5">
            <UserAvatar name={user.name} picture={user.profilePicture} size="large" />
            <div className="min-w-0">
              <h2 id="profile-name" className="text-xl font-semibold wrap-anywhere">
                {user.name}
              </h2>
              <p className="mt-0.5 text-muted-foreground wrap-anywhere">{user.email}</p>
            </div>
          </div>
          <p className="mt-6 max-w-prose border-t pt-4 text-sm text-muted-foreground">{SOURCE_NOTE}</p>
        </div>
      </section>
      <AppSettingsSection />
      <InstallAppSection />
      <JobPreferencesSection />
      <AiKeySection />
    </>
  )
}

import { useTheme } from '@/app/use-theme'
import { Button } from '@/components/ui/button'
import { useLogout } from '@/features/auth/use-logout'
import {
  APP_SETTINGS_TITLE,
  SIGN_OUT,
  SIGNING_OUT,
  THEME_LABELS,
  THEME_LEGEND,
} from '@/features/profile/profile-copy'
import { isTheme, THEMES } from '@/lib/theme'

/** Theme and Sign out on the profile page, at every width: the sidebar's user menu is absent on phones. */
export function AppSettingsSection() {
  const { theme, setTheme } = useTheme()
  const logout = useLogout()

  return (
    <section
      aria-labelledby="app-settings-title"
      className="mt-8 flex max-w-xl flex-col gap-4 rounded-lg border bg-card p-6 text-card-foreground"
    >
      <h2 id="app-settings-title" className="text-xl font-semibold">
        {APP_SETTINGS_TITLE}
      </h2>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium text-muted-foreground">{THEME_LEGEND}</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {THEMES.map((option) => (
            <label key={option} className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="radio"
                name="theme"
                value={option}
                checked={theme === option}
                onChange={(event) => {
                  if (isTheme(event.target.value)) setTheme(event.target.value)
                }}
                className="size-4 shrink-0 accent-primary outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-lg:size-6"
              />
              {THEME_LABELS[option]}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <Button type="button" variant="outline" disabled={logout.isPending} onClick={() => logout.mutate()}>
          {logout.isPending ? SIGNING_OUT : SIGN_OUT}
        </Button>
      </div>
    </section>
  )
}

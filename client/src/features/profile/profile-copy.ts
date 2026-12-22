// The words of the profile page, in one place so the page and its tests cannot drift apart.

import type { Theme } from '@/lib/theme'

export const PROFILE_TITLE = 'Profile'
export const PROFILE_DESCRIPTION = 'Your JobVault account.'

export const MEMBER_SINCE = 'Member since'

export const APP_SETTINGS_TITLE = 'App settings'
export const THEME_LEGEND = 'Theme'
export const THEME_LABELS: Record<Theme, string> = { light: 'Light', dark: 'Dark', system: 'System' }
export const SIGN_OUT = 'Sign out'
export const SIGNING_OUT = 'Signing out…'

// docs/KNOWN_ISSUES.md section 3 "No profile refresh": name, email and picture are stored at the first sign-in and
// never updated, so the page says that instead of implying they follow the Google account.
export const SOURCE_NOTE =
  'Your name, email and picture come from your Google account as it was when you first signed in. JobVault doesn’t change or refresh them.'

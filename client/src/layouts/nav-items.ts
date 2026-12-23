import { Compass, FolderOpen, Inbox, Mail, Plus, Sparkles, SquareKanban, Users, type LucideIcon } from 'lucide-react'

export interface NavItem {
  label: string
  to: string
  icon: LucideIcon
}

// Only routes that exist are listed: a new page adds its own line, so there are no dead links.

/** The pages in the phone's bottom bar, in order. */
export const BAR_NAV_ITEMS: readonly NavItem[] = [
  { label: 'Tracker', to: '/tracker', icon: SquareKanban },
  { label: 'Explore', to: '/explore', icon: Compass },
  { label: 'For you', to: '/for-you', icon: Sparkles },
  { label: 'Communities', to: '/communities', icon: Users },
]

/** The pages behind the phone's menu button. */
export const MENU_NAV_ITEMS: readonly NavItem[] = [
  { label: 'My contributions', to: '/contributions', icon: FolderOpen },
  { label: 'Pending posts', to: '/pending', icon: Inbox },
  { label: 'HR contacts', to: '/contacts', icon: Mail },
]

/** The sidebar on wide screens: every page, then the Add job action. */
export const NAV_ITEMS: readonly NavItem[] = [
  ...BAR_NAV_ITEMS,
  ...MENU_NAV_ITEMS,
  { label: 'Add job', to: '/jobs/new', icon: Plus },
]

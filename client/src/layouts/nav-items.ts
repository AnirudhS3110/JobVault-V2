import { Compass, FolderOpen, LayoutDashboard, Mail, Plus, Sparkles, SquareKanban, Users, type LucideIcon } from 'lucide-react'

export interface NavItem {
  label: string
  to: string
  icon: LucideIcon
  /** Match the path exactly, so `/` is not "current" on every page. */
  end?: boolean
}

/**
 * The sidebar. Only routes that exist are listed: each stage adds its own line when it adds its page, so
 * there are no dead links and no placeholder pages.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { label: 'Dashboard', to: '/', icon: LayoutDashboard, end: true },
  { label: 'Explore', to: '/explore', icon: Compass },
  { label: 'For you', to: '/for-you', icon: Sparkles },
  { label: 'Communities', to: '/communities', icon: Users },
  { label: 'HR contacts', to: '/contacts', icon: Mail },
  { label: 'Tracker', to: '/tracker', icon: SquareKanban },
  { label: 'My contributions', to: '/contributions', icon: FolderOpen },
  { label: 'Add job', to: '/jobs/new', icon: Plus },
]

/** The seven pages, without the Add job action: the phone menu lists these. */
export const PAGE_NAV_ITEMS: readonly NavItem[] = NAV_ITEMS.filter((item) => item.to !== '/jobs/new')

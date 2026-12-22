import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { NAV_ITEMS } from '@/layouts/nav-items'
import { UserMenu } from '@/layouts/user-menu'
import { Wordmark } from '@/layouts/wordmark'
import { cn } from '@/lib/utils'

interface SidebarContentProps {
  onNavigate?: () => void
  /** Icons only on wide screens. The drawer never folds. */
  collapsed?: boolean
  onToggleCollapsed?: () => void
}

/** Wordmark, navigation and user menu. Rendered in the fixed sidebar on wide screens and in the drawer on narrow ones. */
export function SidebarContent({ onNavigate, collapsed = false, onToggleCollapsed }: SidebarContentProps) {
  const toggleLabel = collapsed ? 'Expand sidebar' : 'Collapse sidebar'

  return (
    <div className="flex h-full flex-col gap-4 bg-sidebar p-3 text-sidebar-foreground">
      <div className={cn('flex items-center pt-2', collapsed ? 'flex-col gap-2' : 'justify-between px-2')}>
        <Wordmark markOnly={collapsed} />
        {onToggleCollapsed && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={toggleLabel}
            aria-expanded={!collapsed}
            title={toggleLabel}
            onClick={onToggleCollapsed}
            className="shrink-0 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          >
            {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
          </Button>
        )}
      </div>
      <nav aria-label="Main" className="flex-1">
        <ul className="flex flex-col gap-1">
          {NAV_ITEMS.map(({ label, to, icon: Icon, end }) => (
            <li key={to} className="group relative">
              <NavLink
                to={to}
                end={end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-11 items-center rounded-lg text-sm outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring lg:min-h-9',
                    collapsed ? 'justify-center px-0' : 'gap-3 px-3',
                    isActive && 'bg-sidebar-accent font-medium text-sidebar-accent-foreground',
                  )
                }
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                <span className={collapsed ? 'sr-only' : undefined}>{label}</span>
              </NavLink>
              {collapsed && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-full z-50 ml-2 hidden -translate-y-1/2 rounded-md border border-border bg-popover px-2 py-1 text-xs font-medium whitespace-nowrap text-popover-foreground shadow-md group-hover:block group-focus-within:block"
                >
                  {label}
                </span>
              )}
            </li>
          ))}
        </ul>
      </nav>
      <div className="border-t border-sidebar-border pt-3">
        <UserMenu collapsed={collapsed} />
      </div>
    </div>
  )
}

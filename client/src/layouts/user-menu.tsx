import { ChevronsUpDown, LogOut, UserRound } from 'lucide-react'
import { useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTheme } from '@/app/use-theme'
import { UserAvatar } from '@/components/shared/user-avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useAuthenticatedUser } from '@/features/auth/use-auth'
import { useLogout } from '@/features/auth/use-logout'
import { isTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'

/** The signed-in user at the foot of the sidebar: the profile page, the theme choice and Sign out. */
export function UserMenu({ collapsed = false }: { collapsed?: boolean }) {
  const user = useAuthenticatedUser()
  const { theme, setTheme } = useTheme()
  const logout = useLogout()
  const { pathname } = useLocation()
  // Radix gives focus back to the menu button when the menu closes. After choosing Profile that would take focus
  // off the page heading that navigation has just focused (use-focus-on-navigation), so it is skipped that once.
  const leavingForProfile = useRef(false)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        title={collapsed ? user.name : undefined}
        className={cn(
          'flex w-full items-center rounded-lg text-left outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[state=open]:bg-sidebar-accent',
          collapsed ? 'justify-center p-1.5' : 'gap-3 p-2',
        )}
      >
        <UserAvatar name={user.name} picture={user.profilePicture} />
        {collapsed ? (
          <span className="sr-only">{user.name}</span>
        ) : (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{user.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
            </span>
            <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="start"
        className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
        onCloseAutoFocus={(event) => {
          if (leavingForProfile.current) event.preventDefault()
          leavingForProfile.current = false
        }}
      >
        <DropdownMenuItem asChild>
          <Link
            to="/profile"
            onClick={() => {
              // Choosing the page you are already on changes nothing, so focus goes back to the button as usual.
              leavingForProfile.current = pathname !== '/profile'
            }}
          >
            <UserRound aria-hidden="true" />
            Profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={(value) => {
            if (isTheme(value)) setTheme(value)
          }}
        >
          <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={logout.isPending} onSelect={() => logout.mutate()}>
          <LogOut aria-hidden="true" />
          {logout.isPending ? 'Signing out…' : 'Sign out'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

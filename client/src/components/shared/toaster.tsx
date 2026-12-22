import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { useTheme } from '@/app/use-theme'
import { useMediaQuery } from '@/hooks/use-media-query'
import { SIDEBAR_QUERY } from '@/layouts/breakpoints'

/**
 * The one toast host (mounted once in AppProviders). Toasts confirm or report an action the user just
 * took ("Signed out", "We couldn't sign you out"); a page that failed to load uses ErrorState instead.
 * Styled with the theme tokens and follows the light/dark choice. On phones they sit at the top centre so
 * they never cover the Add job button.
 */
export function Toaster(props: ToasterProps) {
  const { resolvedTheme } = useTheme()
  const isWide = useMediaQuery(SIDEBAR_QUERY)

  return (
    <Sonner
      theme={resolvedTheme}
      position={isWide ? 'bottom-right' : 'top-center'}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

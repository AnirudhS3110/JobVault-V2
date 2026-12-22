import { Menu } from 'lucide-react'
import { CountBubble } from '@/components/shared/count-bubble'
import { SheetTrigger } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { openNavigationLabel } from '@/features/communities/communities-copy'
import { useNewJobs } from '@/features/communities/use-communities'
import { Wordmark } from '@/layouts/wordmark'

/** The bar above pages on screens narrower than the fixed sidebar. Must sit inside the shell's <Sheet>. */
export function Topbar() {
  const newJobs = useNewJobs()
  const newJobCount = newJobs.isError ? 0 : (newJobs.data?.total ?? 0)

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/95 px-3">
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label={openNavigationLabel(newJobCount)}
          className="relative size-11"
        >
          <Menu aria-hidden="true" />
          {newJobCount > 0 && (
            <CountBubble
              count={newJobCount}
              className="absolute top-1 right-1 min-w-4 px-1 text-[10px] leading-4"
            />
          )}
        </Button>
      </SheetTrigger>
      <Wordmark />
    </header>
  )
}

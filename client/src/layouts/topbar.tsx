import { Wordmark } from '@/layouts/wordmark'

/** The bar above pages on screens narrower than the fixed sidebar: just the wordmark, below the phone's status area. */
export function Topbar() {
  return (
    <header
      className="sticky top-0 z-20 border-b bg-background/95"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
    >
      <div className="flex h-14 items-center px-3">
        <Wordmark />
      </div>
    </header>
  )
}

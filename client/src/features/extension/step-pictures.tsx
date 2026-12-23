import { ArrowRight, FileArchive, Folder, FolderOpen } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

// Small drawings of what each step looks like. The step's text says the same, so they are hidden from screen readers.

function Picture({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn('h-32 overflow-hidden rounded-lg border border-border bg-muted text-xs text-muted-foreground select-none', className)}
    >
      {children}
    </div>
  )
}

/** The part of the browser's extensions page that a step is about. */
function ExtensionsPage({ children }: { children: ReactNode }) {
  return (
    <Picture className="px-3 pt-3">
      <div className="h-full rounded-t-md border border-b-0 border-border bg-card">
        <div className="border-b border-border px-2.5 py-1.5">chrome://extensions</div>
        {children}
      </div>
    </Picture>
  )
}

const marked = 'rounded-md outline-2 outline-offset-3 outline-primary'

export function UnzipPicture() {
  return (
    <Picture className="flex items-center justify-center gap-4">
      <span className="flex flex-col items-center gap-1.5">
        <FileArchive className="size-9" strokeWidth={1.5} />
        .zip
      </span>
      <ArrowRight className="size-4" />
      <span className="flex flex-col items-center gap-1.5 text-foreground">
        <Folder className="size-9 fill-accent text-primary" strokeWidth={1.5} />
        jobvault-extension
      </span>
    </Picture>
  )
}

export function DeveloperModePicture() {
  return (
    <ExtensionsPage>
      <div className="flex items-center justify-between px-2.5 py-3.5">
        <span className="font-medium text-foreground">Extensions</span>
        <span className={cn('flex items-center gap-2 text-foreground', marked)}>
          Developer mode
          <span className="flex h-4 w-7 justify-end rounded-full bg-primary p-0.5">
            <span className="size-3 rounded-full bg-primary-foreground" />
          </span>
        </span>
      </div>
    </ExtensionsPage>
  )
}

export function LoadUnpackedPicture() {
  return (
    <ExtensionsPage>
      <div className="px-2.5 py-3">
        <span className={cn('inline-block border border-border px-2 py-1 font-medium text-foreground', marked)}>Load unpacked</span>
        <span className="mt-3 flex items-center gap-1.5 text-foreground">
          <FolderOpen className="size-4 text-primary" />
          jobvault-extension
        </span>
      </div>
    </ExtensionsPage>
  )
}

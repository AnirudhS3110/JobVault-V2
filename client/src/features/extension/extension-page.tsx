import { CircleCheck, Download } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CopyButton } from '@/components/shared/copy-button'
import { ExternalLink } from '@/components/shared/external-link'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { DeveloperModePicture, LoadUnpackedPicture, UnzipPicture } from '@/features/extension/step-pictures'
import { useExtensionInstalled } from '@/features/extension/use-extension-installed'

/** Built for this site's own address together with the site (client/Dockerfile; in development, vite.config.ts). */
const DOWNLOAD_PATH = '/downloads/jobvault-extension.zip'
/** Brave opens its own extensions page for this address too. A page may not link to it, so it is copied. */
const EXTENSIONS_PAGE = 'chrome://extensions'

function Step({ number, title, picture, children }: { number: number; title: string; picture: ReactNode; children: ReactNode }) {
  return (
    <li className="grid gap-x-8 gap-y-4 py-6 sm:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="flex gap-4">
        <span aria-hidden="true" className="w-5 shrink-0 text-lg font-semibold text-primary tabular-nums">
          {number}
        </span>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{title}</h2>
          <div className="mt-1.5 space-y-3">{children}</div>
        </div>
      </div>
      {picture}
    </li>
  )
}

function InstalledNote() {
  return (
    <div className="mb-2 flex gap-3 rounded-lg border border-primary bg-card px-5 py-4">
      <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
      <div className="min-w-0 space-y-1.5">
        <p className="font-semibold">The extension is installed</p>
        <p>
          Open <ExternalLink href="https://www.linkedin.com/feed/">your feed on</ExternalLink>, click the puzzle piece next to the address
          bar, choose JobVault and press Start scan. What you send waits in{' '}
          <Link to="/pending" className="text-primary underline underline-offset-4 hover:text-primary/80">
            Pending posts
          </Link>
          .
        </p>
        <p className="text-muted-foreground">To update it later, do the steps below again with a new download.</p>
      </div>
    </div>
  )
}

/** How to add the browser extension by hand: a website cannot install one itself. */
export function ExtensionPage() {
  const installed = useExtensionInstalled()

  return (
    <>
      <PageHeader
        title="Get the extension"
        description="It collects job posts while you scroll LinkedIn. For Chrome and Brave on a computer, not on a phone."
      />
      <div role="status">
        {installed === true && <InstalledNote />}
        {installed === false && <p className="text-muted-foreground">Not installed in this browser yet.</p>}
      </div>
      <ol aria-label="Steps" className="divide-y divide-border">
        <Step number={1} title="Download and unzip" picture={<UnzipPicture />}>
          <p>On Windows, right-click the file and choose Extract All. Keep the folder: the browser runs the extension from it.</p>
          <Button asChild>
            <a href={DOWNLOAD_PATH} download>
              <Download aria-hidden="true" data-icon="inline-start" />
              Download the extension
            </a>
          </Button>
        </Step>
        <Step number={2} title="Open the extensions page" picture={<DeveloperModePicture />}>
          <p>Copy this address, paste it into a new tab and turn on Developer mode at the top right.</p>
          <CopyButton value={EXTENSIONS_PAGE} variant="chip" />
        </Step>
        <Step number={3} title="Load the folder" picture={<LoadUnpackedPicture />}>
          <p>Click Load unpacked and choose the unzipped folder. Then come back here: this page tells you when it worked.</p>
        </Step>
      </ol>
      <p className="border-t border-border pt-5 text-sm text-muted-foreground">
        LinkedIn’s rules do not allow extensions that collect posts, so it may limit your account.
      </p>
    </>
  )
}

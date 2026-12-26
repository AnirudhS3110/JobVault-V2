import { Inbox } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { CreatorBadge } from '@/components/shared/creator-badge'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { ExternalLink } from '@/components/shared/external-link'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { PageHeader } from '@/components/shared/page-header'
import { Pagination } from '@/components/shared/pagination'
import { TagInput } from '@/components/shared/tag-input'
import { StatusBadge } from '@/components/shared/status-badge'
import { VisibilityBadge } from '@/components/shared/visibility-badge'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/services/api-error'
import { APPLICATION_STATUSES } from '@/types/application-status'

const SWATCHES = [
  ['Paper', 'bg-background'],
  ['Sheet', 'bg-card'],
  ['Margin', 'bg-muted'],
  ['Accent', 'bg-accent'],
  ['Copper', 'bg-primary'],
  ['Ink', 'bg-foreground'],
  ['Destructive', 'bg-destructive'],
] as const

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-border py-8">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  )
}

/**
 * Development only (registered in routes.tsx under import.meta.env.DEV, absent from the production build):
 * every shared building block in its states, so it can be looked at and screenshotted at any width.
 */
export function ComponentsGalleryPage() {
  const [page, setPage] = useState(2)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [skills, setSkills] = useState<string[]>(['Node.js', 'MongoDB'])
  const [pending, setPending] = useState(false)

  const confirm = () => {
    setPending(true)
    window.setTimeout(() => {
      setPending(false)
      setConfirmOpen(false)
      toast.success('Job removed')
    }, 1200)
  }

  return (
    <>
      <PageHeader
        title="Component gallery"
        description="Development only. Every shared building block in its states."
        actions={<Button variant="outline">Secondary action</Button>}
      />

      <Section title="Colour">
        <ul className="flex flex-wrap gap-3">
          {SWATCHES.map(([name, className]) => (
            <li key={name} className="flex items-center gap-2 text-sm">
              <span aria-hidden="true" className={`size-8 rounded-md border border-border ${className}`} />
              {name}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Type">
        <p className="font-heading text-3xl font-semibold tracking-tight">Literata for page titles</p>
        <p className="max-w-prose">
          Instrument Sans carries everything else: job titles, descriptions, forms and menus. A longer sentence shows how
          body text settles on a line of about seventy characters, which is where it stays easy to read.
        </p>
        <p className="text-sm text-muted-foreground">Muted text, used for secondary lines and help.</p>
        <div className="flex flex-wrap gap-2">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Destructive</Button>
          <Button disabled>Disabled</Button>
        </div>
      </Section>

      <Section title="Status badges">
        <ul className="flex flex-wrap gap-3">
          {APPLICATION_STATUSES.map((status) => (
            <li key={status}>
              <StatusBadge status={status} />
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Visibility badges">
        <div className="flex flex-wrap gap-3">
          <VisibilityBadge visibility="PUBLIC" />
          <VisibilityBadge visibility="PRIVATE" />
        </div>
      </Section>

      <Section title="Empty state">
        <EmptyState
          icon={Inbox}
          title="No saved jobs yet"
          description="Save a job from Explore and it will show up here."
          action={<Button>Explore jobs</Button>}
        />
      </Section>

      <Section title="Error states">
        <ErrorState
          title="Couldn’t load your jobs"
          error={new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'Network Error' })}
          onRetry={() => toast.info('Retrying…')}
        />
        <ErrorState
          title="Couldn’t load the job"
          error={new ApiError({ status: 404, code: 'NOT_FOUND', message: 'Job not found' })}
        />
      </Section>

      <Section title="Loading">
        <LoadingSkeleton label="Loading jobs" count={3} />
        <LoadingSkeleton variant="cards" label="Loading cards" count={3} />
      </Section>

      <Section title="Pagination">
        <Pagination pagination={{ page, limit: 20, total: 137, totalPages: 7 }} onPageChange={setPage} />
      </Section>

      <Section title="Creator badge">
        <div className="flex flex-col gap-3 text-sm">
          <CreatorBadge creator={{ name: 'Jane Doe', profilePicture: null }} />
          <CreatorBadge creator={{ name: 'Priya Raman-Venkataraghavan of a very long organisation name', profilePicture: null }} className="max-w-64" />
          <CreatorBadge creator={null} />
        </div>
      </Section>

      <Section title="External link">
        <div className="flex flex-col items-start gap-3">
          <ExternalLink href="https://careers.example.com/jobs/1">Original posting</ExternalLink>
          <ExternalLink href="https://example.com/apply" />
          <ExternalLink href="javascript:alert(1)">Not a web address, shown as text</ExternalLink>
        </div>
      </Section>

      <Section title="Tag input">
        <div className="flex max-w-md flex-col gap-2">
          <label htmlFor="gallery-skills" className="text-sm font-medium">
            Skills
          </label>
          <TagInput
            id="gallery-skills"
            listLabel="Added skills"
            values={skills}
            onChange={setSkills}
            maxItems={8}
            maxLength={20}
            messages={{ duplicate: 'That skill is already in the list.', tooLong: 'A skill must be at most 20 characters.', tooMany: 'You can add up to 8 skills.' }}
          />
        </div>
      </Section>

      <Section title="Confirm dialog and toasts">
        <div className="flex flex-wrap gap-2">
          <Button variant="destructive" onClick={() => setConfirmOpen(true)}>
            Remove job…
          </Button>
          <Button variant="outline" onClick={() => toast.success('Saved')}>
            Success toast
          </Button>
          <Button variant="outline" onClick={() => toast.error('We couldn’t save that. Please try again.')}>
            Error toast
          </Button>
        </div>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Remove this job?"
          description="People tracking it will see that the poster removed it. This cannot be undone."
          confirmLabel="Remove job"
          destructive
          isPending={pending}
          onConfirm={confirm}
        />
      </Section>
    </>
  )
}

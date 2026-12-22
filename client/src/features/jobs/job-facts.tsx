import type { ReactNode } from 'react'
import { CopyButton } from '@/components/shared/copy-button'
import { CreatorBadge } from '@/components/shared/creator-badge'
import { ExternalLink } from '@/components/shared/external-link'
import { closingInfo } from '@/features/jobs/job-dates'
import type { Job } from '@/features/jobs/job-schemas'
import { JOB_DEPARTMENT_LABELS } from '@/features/jobs/jobs-copy'
import { formatDate } from '@/lib/format-date'

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  )
}

/** The short facts of a job, as a ruled list. Facts the job does not have are left out. */
export function JobFacts({ job }: { job: Job }) {
  const posted = formatDate(job.createdAt)
  const closing = closingInfo(job.closingDate)

  return (
    <dl className="divide-y divide-border rounded-lg border border-border bg-card px-4 text-sm">
      {job.location && <Fact label="Location">{job.location}</Fact>}
      {job.employmentType && <Fact label="Employment type">{job.employmentType}</Fact>}
      {job.department && <Fact label="Department">{JOB_DEPARTMENT_LABELS[job.department]}</Fact>}
      {job.internshipDuration && <Fact label="Internship duration">{job.internshipDuration}</Fact>}
      {job.experience && <Fact label="Experience">{job.experience}</Fact>}
      {job.salary && <Fact label="Salary">{job.salary}</Fact>}
      {closing && <Fact label="Closing date">{closing.closed ? `${closing.date} (closed)` : closing.date}</Fact>}
      <Fact label="Original posting">
        <ExternalLink href={job.sourceUrl} />
      </Fact>
      {job.applicationUrl && (
        <Fact label="Apply">
          <ExternalLink href={job.applicationUrl} />
        </Fact>
      )}
      {(job.contactEmails.length > 0 || job.contactPhones.length > 0) && (
        <Fact label="HR contact">
          <div className="flex flex-wrap gap-2 pt-1">
            {job.contactEmails.map((email, index) => (
              <CopyButton key={`email-${index}-${email}`} value={email} variant="chip" />
            ))}
            {job.contactPhones.map((phone, index) => (
              <CopyButton key={`phone-${index}-${phone}`} value={phone} variant="chip" />
            ))}
          </div>
        </Fact>
      )}
      <Fact label="Shared by">
        <CreatorBadge creator={job.createdBy} />
      </Fact>
      {posted && (
        <Fact label="Posted">
          <time dateTime={job.createdAt}>{posted}</time>
        </Fact>
      )}
    </dl>
  )
}

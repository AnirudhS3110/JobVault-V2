import { Briefcase, CalendarClock, Clock, MapPin, Wallet } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Job } from '@/features/jobs/job-schemas'
import { closingLabel } from '@/features/jobs/job-dates'

function MetaItem({ icon: Icon, children }: { icon: typeof MapPin; children: ReactNode }) {
  return (
    <li className="inline-flex min-w-0 items-center gap-1.5">
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </li>
  )
}

/** Experience, salary, place, kind of work and closing date, each with an icon. Missing facts are left out. */
export function JobMeta({ job }: { job: Pick<Job, 'experience' | 'salary' | 'location' | 'employmentType' | 'closingDate'> }) {
  const closing = closingLabel(job.closingDate)
  if (!job.experience && !job.salary && !job.location && !job.employmentType && !closing) return null

  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
      {job.experience && <MetaItem icon={Briefcase}>{job.experience}</MetaItem>}
      {job.salary && <MetaItem icon={Wallet}>{job.salary}</MetaItem>}
      {job.location && <MetaItem icon={MapPin}>{job.location}</MetaItem>}
      {job.employmentType && <MetaItem icon={Clock}>{job.employmentType}</MetaItem>}
      {closing && <MetaItem icon={CalendarClock}>{closing}</MetaItem>}
    </ul>
  )
}

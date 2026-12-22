import { Fragment, useRef } from 'react'
import { Mail, SearchX } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { CopyButton } from '@/components/shared/copy-button'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { PageHeader } from '@/components/shared/page-header'
import { Pagination } from '@/components/shared/pagination'
import { Button } from '@/components/ui/button'
import type { ContactCompany, ContactJob } from '@/features/contacts/contacts-api'
import {
  CLEAR_SEARCH,
  companiesSummary,
  CONTACTS_DESCRIPTION,
  CONTACTS_LIST_LABEL,
  CONTACTS_TITLE,
  FIRST_PAGE,
  FROM,
  LOAD_CONTACTS_ERROR_TITLE,
  LOADING_CONTACTS_LABEL,
  moreJobs,
  NO_CONTACTS_DESCRIPTION,
  NO_CONTACTS_TITLE,
  NO_MATCH_DESCRIPTION,
  NO_MATCH_TITLE,
  ONLY_YOU,
  PAGE_BEYOND_END_DESCRIPTION,
  PAGE_BEYOND_END_TITLE,
  SEARCH_BY_COMPANY,
} from '@/features/contacts/contacts-copy'
import { useContacts, useContactsParams } from '@/features/contacts/use-contacts'
import { SearchBar } from '@/features/jobs/search-bar'
import { cn } from '@/lib/utils'

/** "Only you" for a private job, the community names for a community job, nothing for a public one. */
function labelsFor(job: ContactJob): string[] {
  if (job.visibility === 'PRIVATE') return [ONLY_YOU]
  if (job.visibility === 'COMMUNITY') return job.communities.map((community) => community.name)
  return []
}

function CompanyRow({ company, from }: { company: ContactCompany; from: string }) {
  const hiddenJobs = Math.max(0, company.jobCount - company.jobs.length)

  return (
    <li className="grid min-w-0 gap-x-5 gap-y-2 px-4 py-3.5 sm:px-5 min-[560px]:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <div className="min-w-0">
        <h2 className="text-base font-semibold break-words">{company.company}</h2>
        {company.jobs.length > 0 && (
          <p className="mt-1 text-xs text-muted-foreground wrap-anywhere">
            {FROM}{' '}
            {company.jobs.map((job, index) => {
              const last = index === company.jobs.length - 1
              const labels = labelsFor(job)
              const separator = index === 0 ? '' : last ? ' and ' : ', '
              return (
                <Fragment key={job.id}>
                  {separator}
                  <Link
                    to={`/jobs/${job.id}`}
                    state={{ from }}
                    className="rounded-sm text-primary underline underline-offset-4 hover:text-primary/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {job.title}
                  </Link>
                  {labels.length > 0 && ` (${labels.join(', ')})`}
                </Fragment>
              )
            })}
            {hiddenJobs > 0 && ` · ${moreJobs(hiddenJobs)}`}
          </p>
        )}
      </div>
      <div className="flex min-w-0 flex-wrap content-start gap-1.5">
        {company.emails.map((email) => (
          <CopyButton key={`email-${email}`} value={email} variant="chip" />
        ))}
        {company.phones.map((phone) => (
          <CopyButton key={`phone-${phone}`} value={phone} variant="chip" />
        ))}
      </div>
    </li>
  )
}

/** Companies with the HR contacts they shared in jobs the person can see, searched and paged in the URL. */
export function ContactsPage() {
  const { params, setQuery, setPage } = useContactsParams()
  const { q, page } = params
  const contacts = useContacts(params)
  const location = useLocation()
  const resultsRef = useRef<HTMLDivElement>(null)
  const from = `${location.pathname}${location.search}`

  const changePage = (next: number) => {
    setPage(next)
    resultsRef.current?.scrollIntoView?.({ block: 'start' })
  }

  const renderResults = () => {
    if (contacts.isError) {
      return (
        <ErrorState
          error={contacts.error}
          title={LOAD_CONTACTS_ERROR_TITLE}
          onRetry={() => void contacts.refetch()}
          isRetrying={contacts.isFetching}
        />
      )
    }
    if (!contacts.data) return <LoadingSkeleton label={LOADING_CONTACTS_LABEL} count={3} />

    const { companies, pagination } = contacts.data
    if (companies.length === 0 && page > 1) {
      return (
        <EmptyState
          icon={SearchX}
          title={PAGE_BEYOND_END_TITLE}
          description={PAGE_BEYOND_END_DESCRIPTION}
          action={
            <Button variant="outline" onClick={() => changePage(1)}>
              {FIRST_PAGE}
            </Button>
          }
        />
      )
    }
    if (companies.length === 0 && q) {
      return (
        <EmptyState
          icon={SearchX}
          title={NO_MATCH_TITLE}
          description={`Nothing matched “${q}”. ${NO_MATCH_DESCRIPTION}`}
          action={
            <Button variant="outline" onClick={() => setQuery('')}>
              {CLEAR_SEARCH}
            </Button>
          }
        />
      )
    }
    if (companies.length === 0) {
      return <EmptyState icon={Mail} title={NO_CONTACTS_TITLE} description={NO_CONTACTS_DESCRIPTION} />
    }

    return (
      <>
        <p role="status" className="pb-3 text-sm text-muted-foreground">
          {companiesSummary(pagination.total, q)}
        </p>
        <ul
          aria-label={CONTACTS_LIST_LABEL}
          aria-busy={contacts.isPlaceholderData}
          className={cn('divide-y divide-border overflow-hidden rounded-lg border border-border bg-card transition-opacity', contacts.isPlaceholderData && 'opacity-60')}
        >
          {companies.map((company) => (
            <CompanyRow key={company.company} company={company} from={from} />
          ))}
        </ul>
        <Pagination pagination={pagination} onPageChange={changePage} />
      </>
    )
  }

  return (
    <div className="flex max-w-3xl flex-col">
      <PageHeader title={CONTACTS_TITLE} description={CONTACTS_DESCRIPTION} />
      <SearchBar query={q} onSearch={setQuery} label={SEARCH_BY_COMPANY} placeholder={SEARCH_BY_COMPANY} />
      <div ref={resultsRef} className="scroll-mt-4">
        {renderResults()}
      </div>
    </div>
  )
}

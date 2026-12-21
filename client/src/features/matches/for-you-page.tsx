import { useQueryClient } from '@tanstack/react-query'
import { Clock, Info, SearchX, Sparkles, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { aiKeyKeys } from '@/features/ai-key/ai-key-api'
import { useAiKey } from '@/features/ai-key/use-ai-key'
import { InlineNotice } from '@/features/extraction/inline-notice'
import { useJobPreferences } from '@/features/job-preferences/use-job-preferences'
import { groupMatches, type MatchBand } from '@/features/matches/match-bands'
import { MatchRow } from '@/features/matches/match-row'
import type { Match, MatchesState } from '@/features/matches/matches-api'
import {
  FIND_MATCHES,
  FIND_MATCHES_AGAIN,
  GO_TO_AI_HELP,
  GO_TO_PREFERENCES,
  GROUP_TITLES,
  HIDE_WEAKER,
  KEY_REJECTED_BODY,
  KEY_REJECTED_TITLE,
  LOADING,
  LOAD_FAILED,
  NEVER_RUN_BODY,
  NEVER_RUN_TITLE,
  NEXT_JOBS_NOTE,
  NO_KEY_BODY,
  NO_KEY_TITLE,
  NO_PREFERENCES_BODY,
  NO_PREFERENCES_TITLE,
  NO_FURTHER_SUITABLE_BODY,
  NO_FURTHER_SUITABLE_TITLE,
  NO_SUITABLE_BODY,
  NO_SUITABLE_TITLE,
  NOTHING_NEW_BODY,
  NOTHING_NEW_TITLE,
  ONLY_WEAKER,
  OUTDATED_BODY,
  OUTDATED_TITLE,
  PERCENT_MEANING,
  PROFILE_AI_HELP_PATH,
  PROFILE_PREFERENCES_PATH,
  readingJobs,
  RUNNING_BODY,
  SHOW_WEAKER,
  TITLE,
  UNAVAILABLE_BODY,
  UNAVAILABLE_TITLE,
  UNSCORED_NOTE,
  matchCount,
  scoredOf,
} from '@/features/matches/matches-copy'
import { describeRunFailure, describeStartFailure, type MatchAction } from '@/features/matches/matches-errors'
import { useMatches, useStartMatchRun } from '@/features/matches/use-matches'

function ProfileAction({ to, label }: { to: string; label: string }) {
  return (
    <Button asChild variant="outline">
      <Link to={to}>{label}</Link>
    </Button>
  )
}

/** Undefined when there is nothing to offer, so the notice leaves no empty row for buttons. */
function failureActions(actions: readonly MatchAction[]): ReactNode {
  if (actions.length === 0) return undefined
  return (
    <>
      {actions.includes('ai-help') && <ProfileAction to={PROFILE_AI_HELP_PATH} label={GO_TO_AI_HELP} />}
      {actions.includes('preferences') && <ProfileAction to={PROFILE_PREFERENCES_PATH} label={GO_TO_PREFERENCES} />}
    </>
  )
}

function MatchList({ band, matches }: { band: MatchBand; matches: readonly Match[] }) {
  return (
    <ul
      aria-label={GROUP_TITLES[band]}
      className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card"
    >
      {matches.map((match) => (
        <MatchRow key={match.job.id} match={match} />
      ))}
    </ul>
  )
}

function GroupHeader({ band, count }: { band: MatchBand; count: number }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 id={`matches-${band}`} className="text-lg font-semibold">
        {GROUP_TITLES[band]}
      </h2>
      <p className="text-sm text-muted-foreground">{matchCount(count)}</p>
    </div>
  )
}

interface MatchGroupProps {
  band: MatchBand
  matches: readonly Match[]
}

function MatchGroup({ band, matches }: MatchGroupProps) {
  return (
    <section aria-labelledby={`matches-${band}`} className="flex flex-col gap-3">
      <GroupHeader band={band} count={matches.length} />
      {band === 'unscored' && <p className="text-sm text-muted-foreground">{UNSCORED_NOTE}</p>}
      <MatchList band={band} matches={matches} />
    </section>
  )
}

interface WeakerGroupProps {
  matches: readonly Match[]
  open: boolean
  onToggle: () => void
}

function WeakerGroup({ matches, open, onToggle }: WeakerGroupProps) {
  const listId = 'matches-weaker-list'
  return (
    <section aria-labelledby="matches-weaker" className="flex flex-col gap-3">
      <GroupHeader band="weaker" count={matches.length} />
      <Button
        type="button"
        variant="outline"
        className="w-fit"
        aria-expanded={open}
        aria-controls={listId}
        onClick={onToggle}
      >
        {open ? HIDE_WEAKER : SHOW_WEAKER}
      </Button>
      <div id={listId}>{open && <MatchList band="weaker" matches={matches} />}</div>
    </section>
  )
}

function MatchesContent({ data }: { data: MatchesState }) {
  const [weakerOpen, setWeakerOpen] = useState(false)
  const groups = useMemo(() => groupMatches(data.matches), [data.matches])
  if (data.matches.length === 0) return null

  const onlyWeaker =
    groups.strong.length === 0 && groups.good.length === 0 && groups.unscored.length === 0 && groups.weaker.length > 0
  const bands: readonly MatchBand[] = ['strong', 'good', 'weaker', 'unscored']

  return (
    <div className="flex flex-col gap-6">
      {onlyWeaker && <p className="text-sm text-muted-foreground">{ONLY_WEAKER}</p>}
      {bands.map((band) => {
        const matches = groups[band]
        if (matches.length === 0) return null
        if (band === 'weaker') {
          return (
            <WeakerGroup
              key={band}
              matches={matches}
              open={weakerOpen}
              onToggle={() => setWeakerOpen((open) => !open)}
            />
          )
        }
        return <MatchGroup key={band} band={band} matches={matches} />
      })}
    </div>
  )
}

/** Jobs ranked by how well the person's preferences meet each posting's stated requirements. */
export function ForYouPage() {
  const matchesQuery = useMatches()
  const preferences = useJobPreferences()
  const aiKey = useAiKey()
  const queryClient = useQueryClient()
  const start = useStartMatchRun()
  const [nothingNew, setNothingNew] = useState<{ runId: string | null } | null>(null)

  const data = matchesQuery.data
  const activeRun = data?.run && (data.run.status === 'QUEUED' || data.run.status === 'PROCESSING') ? data.run : null
  const runId = data?.run?.id ?? null
  const prefsKnownMissing = preferences.data?.preferences === null
  const keyKnownBad =
    aiKey.data?.available === true &&
    (aiKey.data.key === null || aiKey.data.key.status === 'REJECTED')
  const baseEligible = data?.available === true && !prefsKnownMissing && !keyKnownBad
  const canStart = baseEligible && activeRun === null
  const findDisabled = !canStart || start.isPending

  const startFailure = start.isError ? describeStartFailure(start.error) : null
  const failedRun = data?.run?.status === 'FAILED' ? describeRunFailure(data.run.error) : null
  const incompleteRun =
    data?.run?.status === 'COMPLETED' && data.run.incomplete ? describeRunFailure(data.run.error, true) : null
  const hasOutdated = data?.matches.some((match) => match.outdated) === true
  const showNothingNew = nothingNew !== null && activeRun === null && nothingNew.runId === runId
  const showNextJobs =
    data?.run?.status === 'COMPLETED' && !data.run.incomplete && baseEligible && !showNothingNew
  const completedWithoutFurtherJobs =
    data?.run?.status === 'COMPLETED' &&
    data.run.totalJobs === 0 &&
    data.matches.length > 0 &&
    !showNothingNew

  // A run that ended because Google refused the key must show that in AI help straight away.
  const runErrorCode = data?.run?.error?.code ?? null
  const aiKeyRefreshKey = runErrorCode === 'AI_KEY_REJECTED' ? `${runId ?? ''}:${runErrorCode}` : null
  const lastAiKeyRefreshRef = useRef<string | null>(null)
  useEffect(() => {
    if (!aiKeyRefreshKey) {
      lastAiKeyRefreshRef.current = null
      return
    }
    if (lastAiKeyRefreshRef.current === aiKeyRefreshKey) return
    lastAiKeyRefreshRef.current = aiKeyRefreshKey
    void queryClient.invalidateQueries({ queryKey: aiKeyKeys.all })
  }, [aiKeyRefreshKey, queryClient])

  const handleFindMatches = () => {
    setNothingNew(null)
    start.mutate(undefined, {
      onSuccess: (state) => setNothingNew(state.nothingNew === true ? { runId: state.run?.id ?? null } : null),
    })
  }

  const renderBody = (): ReactNode => {
    if (!data) {
      if (matchesQuery.isError) {
        return (
          <ErrorState
            error={matchesQuery.error}
            title={LOAD_FAILED}
            onRetry={() => void matchesQuery.refetch()}
            isRetrying={matchesQuery.isFetching}
          />
        )
      }
      return <LoadingSkeleton label={LOADING} count={4} />
    }

    if (prefsKnownMissing) {
      return (
        <EmptyState
          icon={Sparkles}
          title={NO_PREFERENCES_TITLE}
          description={NO_PREFERENCES_BODY}
          action={<ProfileAction to={PROFILE_PREFERENCES_PATH} label={GO_TO_PREFERENCES} />}
        />
      )
    }

    const notices: ReactNode[] = []
    if (!data.available) {
      notices.push(
        <InlineNotice key="unavailable" icon={Info} title={UNAVAILABLE_TITLE}>
          {UNAVAILABLE_BODY}
        </InlineNotice>,
      )
    }
    if (data.available && keyKnownBad) {
      const rejected = aiKey.data?.key?.status === 'REJECTED'
      notices.push(
        <InlineNotice
          key="key"
          icon={rejected ? TriangleAlert : Info}
          tone={rejected ? 'warning' : 'neutral'}
          title={rejected ? KEY_REJECTED_TITLE : NO_KEY_TITLE}
          actions={<ProfileAction to={PROFILE_AI_HELP_PATH} label={GO_TO_AI_HELP} />}
        >
          {rejected ? KEY_REJECTED_BODY : NO_KEY_BODY}
        </InlineNotice>,
      )
    }
    if (startFailure) {
      notices.push(
        <InlineNotice
          key="start-error"
          icon={TriangleAlert}
          role="alert"
          tone="warning"
          title={startFailure.title}
          actions={failureActions(startFailure.actions)}
        >
          {startFailure.body}
        </InlineNotice>,
      )
    }
    if (failedRun) {
      notices.push(
        <InlineNotice
          key="failed-run"
          icon={TriangleAlert}
          role="alert"
          tone="warning"
          title={failedRun.title}
          actions={failureActions(failedRun.actions)}
        >
          {failedRun.body}
        </InlineNotice>,
      )
    }
    if (incompleteRun && data.run) {
      notices.push(
        <div key="incomplete" className="flex flex-col gap-2">
          <InlineNotice
            icon={TriangleAlert}
            role="alert"
            tone="warning"
            title={incompleteRun.title}
            actions={failureActions(incompleteRun.actions)}
          >
            {incompleteRun.body}
          </InlineNotice>
          <p role="status" className="text-sm text-muted-foreground">
            {scoredOf(data.run.scoredJobs, data.run.totalJobs)}
          </p>
        </div>,
      )
    }
    if (activeRun) {
      notices.push(
        <InlineNotice
          key="running"
          icon={Clock}
          role="status"
          title={
            activeRun.totalJobs === 0
              ? readingJobs(activeRun.consideredJobs)
              : scoredOf(activeRun.scoredJobs, activeRun.totalJobs)
          }
        >
          {RUNNING_BODY}
        </InlineNotice>,
      )
    }
    if (completedWithoutFurtherJobs) {
      notices.push(
        <InlineNotice
          key="no-further-suitable"
          icon={Info}
          role="status"
          title={NO_FURTHER_SUITABLE_TITLE}
        >
          {NO_FURTHER_SUITABLE_BODY}
        </InlineNotice>,
      )
    }
    if (hasOutdated) {
      notices.push(
        <InlineNotice
          key="outdated"
          icon={Info}
          title={OUTDATED_TITLE}
          actions={
            baseEligible ? (
              <Button type="button" variant="outline" disabled={findDisabled} onClick={handleFindMatches}>
                {FIND_MATCHES_AGAIN}
              </Button>
            ) : undefined
          }
        >
          {OUTDATED_BODY}
        </InlineNotice>,
      )
    }
    if (showNothingNew) {
      notices.push(
        <InlineNotice key="nothing-new" icon={Info} role="status" title={NOTHING_NEW_TITLE}>
          {NOTHING_NEW_BODY}
        </InlineNotice>,
      )
    }
    if (showNextJobs) {
      notices.push(
        <p key="next-jobs" role="status" className="text-sm text-muted-foreground">
          {NEXT_JOBS_NOTE}
        </p>,
      )
    }

    const blocked = !data.available || keyKnownBad
    let emptyState: ReactNode = null
    // `showNothingNew` already says it; "No matches yet, press Find matches" next to it would contradict it.
    if (data.matches.length === 0 && !activeRun && !failedRun && !incompleteRun && !blocked && !showNothingNew) {
      if (data.run?.status === 'COMPLETED') {
        emptyState = <EmptyState icon={SearchX} title={NO_SUITABLE_TITLE} description={NO_SUITABLE_BODY} />
      } else if (data.run === null) {
        emptyState = <EmptyState icon={Sparkles} title={NEVER_RUN_TITLE} description={NEVER_RUN_BODY} />
      }
    }

    return (
      <div className="flex flex-col gap-6">
        {notices}
        <MatchesContent data={data} />
        {emptyState}
      </div>
    )
  }

  return (
    <>
      <PageHeader
        title={TITLE}
        description={PERCENT_MEANING}
        actions={
          data?.available === true ? (
            <Button type="button" disabled={findDisabled} onClick={handleFindMatches}>
              {FIND_MATCHES}
            </Button>
          ) : undefined
        }
      />
      {renderBody()}
    </>
  )
}

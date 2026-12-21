import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JobPreferences } from '@/features/job-preferences/job-preferences-api'
import {
  BAND_LABELS,
  ERROR_FALLBACK_BODIES,
  FIND_MATCHES,
  FIND_MATCHES_AGAIN,
  GO_TO_AI_HELP,
  GO_TO_PREFERENCES,
  GROUP_TITLES,
  INCOMPLETE_TITLE,
  KEY_REJECTED_BODY,
  KEY_REJECTED_TITLE,
  LIMITED_BY_EXPERIENCE,
  LOAD_FAILED,
  LOADING,
  NICE_TO_HAVE,
  NO_KEY_BODY,
  NO_KEY_TITLE,
  NO_FURTHER_SUITABLE_BODY,
  NO_FURTHER_SUITABLE_TITLE,
  NO_PREFERENCES_BODY,
  NO_PREFERENCES_TITLE,
  NO_SCORE,
  HIDE_WEAKER,
  NO_SUITABLE_BODY,
  NO_SUITABLE_TITLE,
  readingJobs,
  NOTHING_NEW_BODY,
  NOTHING_NEW_TITLE,
  NEXT_JOBS_NOTE,
  NEVER_RUN_BODY,
  NEVER_RUN_TITLE,
  OUTDATED,
  OUTDATED_BODY,
  OUTDATED_TITLE,
  PERCENT_MEANING,
  REQUIREMENT_LABELS,
  RUN_ERROR_TITLES,
  RUNNING_BODY,
  SHOW_ALL_REQUIREMENTS,
  SHOW_FEWER_REQUIREMENTS,
  SHOW_WEAKER,
  ONLY_WEAKER,
  START_ERROR_TITLES,
  TITLE,
  UNAVAILABLE_BODY,
  UNAVAILABLE_TITLE,
  UNSCORED_NOTE,
  matchCount,
  scoredOf,
} from '@/features/matches/matches-copy'
import { LOAD_WAIT, advance, startClock } from '@/test/add-job-helpers'
import { aiKeyUnavailable, fakeAiKeyServer, makeAiKey } from '@/test/ai-key-handlers'
import { meSignedIn } from '@/test/auth-handlers'
import { fakeJobPreferencesServer, makeJobPreferences } from '@/test/job-preferences-handlers'
import {
  fakeMatchesServer,
  makeMatch,
  makeMatchRun,
  makeRequirement,
  matchFailureMessages,
  matchesError,
  type FakeMatchesServerOptions,
} from '@/test/matches-handlers'
import { fakeJobsServer, makeJob } from '@/test/jobs-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'
import type { SavedAiKey } from '@/features/ai-key/ai-key-api'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

interface OpenMatchesOptions extends FakeMatchesServerOptions {
  preferences?: JobPreferences | null
  aiKey?: SavedAiKey | null
  aiKeyAvailable?: boolean
}

function openMatches({
  preferences = makeJobPreferences(),
  aiKey = makeAiKey(),
  aiKeyAvailable = true,
  ...matchesOptions
}: OpenMatchesOptions = {}) {
  const prefs = fakeJobPreferencesServer(preferences)
  const keys = aiKeyAvailable ? fakeAiKeyServer(aiKey) : null
  const matchesServer = fakeMatchesServer(matchesOptions)
  server.use(
    meSignedIn(),
    ...prefs.handlers,
    ...(keys ? keys.handlers : [aiKeyUnavailable]),
    ...matchesServer.handlers,
  )
  const view = renderApp('/for-you')
  return { prefs, keys, matchesServer, ...view }
}

const region = (name: string) => screen.getByRole('region', { name })

function rowOf(title: string): HTMLElement {
  const link = screen.getByRole('link', { name: title })
  const row = link.closest('li')
  if (!row) throw new Error(`No row for ${title}`)
  return row
}

async function waitForMatches() {
  await screen.findByRole('heading', { level: 1, name: TITLE }, LOAD_WAIT)
  await waitFor(() => expect(screen.queryByText(`${LOADING}…`)).not.toBeInTheDocument(), LOAD_WAIT)
}

describe('For you page: groups', () => {
  it('shows the four groups in order with their counts and keeps the server order', async () => {
    openMatches({
      matches: [
        makeMatch({ score: 80, job: { title: 'Strong first' } }),
        makeMatch({ score: 79, job: { title: 'Good first' } }),
        makeMatch({ score: 100, job: { title: 'Strong second' } }),
        makeMatch({ score: 59, job: { title: 'Weak first' } }),
        makeMatch({ score: null, job: { title: 'Unscored' } }),
        makeMatch({ score: 0, job: { title: 'Weak second' } }),
        makeMatch({ score: 60, job: { title: 'Good second' } }),
      ],
    })
    await waitForMatches()

    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      GROUP_TITLES.strong,
      GROUP_TITLES.good,
      GROUP_TITLES.weaker,
      GROUP_TITLES.unscored,
    ])
    expect(within(region(GROUP_TITLES.strong)).getByText(matchCount(2))).toBeInTheDocument()
    expect(within(region(GROUP_TITLES.good)).getByText(matchCount(2))).toBeInTheDocument()
    expect(within(region(GROUP_TITLES.weaker)).getByText(matchCount(2))).toBeInTheDocument()
    expect(within(region(GROUP_TITLES.unscored)).getByText(matchCount(1))).toBeInTheDocument()

    const strongRegion = region(GROUP_TITLES.strong)
    expect(within(strongRegion).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Strong first',
      'Strong second',
    ])
    const goodRegion = region(GROUP_TITLES.good)
    expect(within(goodRegion).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Good first',
      'Good second',
    ])
    expect(within(strongRegion).getAllByText('80%', { exact: true })).toHaveLength(1)
    expect(within(strongRegion).getByText('100%')).toBeInTheDocument()
  })

  it('explains the percentage without ever calling it a chance of being called', async () => {
    openMatches({ matches: [makeMatch()] })
    await waitForMatches()

    expect(screen.getByText(PERCENT_MEANING)).toBeInTheDocument()
    expect(screen.getByText(/not the chance of being called/)).toBeInTheDocument()
  })

  it('hides empty groups', async () => {
    openMatches({ matches: [makeMatch({ score: 90 })] })
    await waitForMatches()

    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      GROUP_TITLES.strong,
    ])
    expect(screen.queryByRole('button', { name: SHOW_WEAKER })).not.toBeInTheDocument()
    expect(screen.queryByText(UNSCORED_NOTE)).not.toBeInTheDocument()
  })

  it('closes weaker matches behind Show weaker matches with aria-expanded, and says plainly when only they exist', async () => {
    const user = userEvent.setup()
    openMatches({
      matches: [
        makeMatch({ score: 40, job: { title: 'Weaker role' } }),
      ],
    })
    await waitForMatches()

    expect(screen.getByText(ONLY_WEAKER)).toBeInTheDocument()
    const button = screen.getByRole('button', { name: SHOW_WEAKER })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: 'Weaker role' })).not.toBeInTheDocument()

    await user.click(button)

    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(button).toHaveAccessibleName(HIDE_WEAKER)
    expect(button).toHaveFocus()
    expect(screen.getByRole('link', { name: 'Weaker role' })).toBeInTheDocument()

    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: 'Weaker role' })).not.toBeInTheDocument()
  })

  it('says why an unscored posting has no percentage', async () => {
    openMatches({
      matches: [makeMatch({ score: null, job: { title: 'Vague role' } })],
    })
    await waitForMatches()

    expect(screen.getByText(UNSCORED_NOTE)).toBeInTheDocument()
    const row = rowOf('Vague role')
    expect(within(row).getByText(NO_SCORE)).toBeInTheDocument()
    expect(within(row).getByText(BAND_LABELS.unscored)).toBeInTheDocument()
    expect(within(row).queryByText(/%/)).not.toBeInTheDocument()
  })
})

describe('For you page: a row', () => {
  it('shows the facts, creator, band words, requirements with must-haves first and nice-to-haves marked, and the save button', async () => {
    const match = makeMatch({
      score: 92,
      job: {
        id: '665f1c2e9b1e8a0012345678',
        title: 'Backend intern',
        company: 'Acme',
        location: 'Bengaluru',
        employmentType: 'Internship',
        skills: ['Node.js', 'MongoDB'],
        createdBy: { name: 'Jane Doe', profilePicture: null },
        closingDate: '2099-01-31T00:00:00.000Z',
      },
      requirements: [
        makeRequirement({ text: 'Docker', importance: 'NICE', result: 'MET' }),
        makeRequirement({ text: 'Node.js', importance: 'MUST', result: 'MET' }),
        makeRequirement({ text: 'SQL', importance: 'MUST', result: 'PARTLY' }),
        makeRequirement({ text: 'AWS', importance: 'NICE', result: 'MISSING' }),
      ],
    })
    openMatches({ matches: [match] })
    await waitForMatches()

    const row = rowOf('Backend intern')
    expect(within(row).getByText('92%')).toBeInTheDocument()
    expect(within(row).getByText(BAND_LABELS.strong)).toBeInTheDocument()
    expect(within(row).getByRole('link', { name: 'Backend intern' })).toHaveAttribute(
      'href',
      `/jobs/${match.job.id}`,
    )
    expect(within(row).getByText('Acme')).toBeInTheDocument()
    expect(within(row).getByText('Bengaluru')).toBeInTheDocument()
    expect(within(row).getByText('Internship')).toBeInTheDocument()
    expect(within(row).getAllByText('Node.js')).toHaveLength(2)
    expect(within(row).getByText('MongoDB')).toBeInTheDocument()
    expect(within(row).getByText('Jane Doe')).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: 'Save Backend intern' })).toBeInTheDocument()

    expect(within(row).getByText(REQUIREMENT_LABELS.MET)).toBeInTheDocument()
    expect(within(row).getByText(REQUIREMENT_LABELS.PARTLY)).toBeInTheDocument()
    expect(within(row).getByText(REQUIREMENT_LABELS.MISSING)).toBeInTheDocument()
    expect(within(row).getAllByText(NICE_TO_HAVE)).toHaveLength(2)
    const text = row.textContent ?? ''
    expect(text.indexOf(REQUIREMENT_LABELS.MET)).toBeLessThan(text.indexOf(REQUIREMENT_LABELS.PARTLY))
    expect(text.indexOf(REQUIREMENT_LABELS.PARTLY)).toBeLessThan(text.indexOf(REQUIREMENT_LABELS.MISSING))
    expect(text.indexOf('Node.js', text.indexOf(REQUIREMENT_LABELS.MET))).toBeLessThan(
      text.indexOf('Docker', text.indexOf(REQUIREMENT_LABELS.MET)),
    )
  })

  it('explains when missing experience limited the score', async () => {
    openMatches({
      matches: [
        makeMatch({ score: 79, limitedByExperience: true, job: { title: 'Limited role' } }),
        makeMatch({ score: 85, job: { title: 'Normal role' } }),
      ],
    })
    await waitForMatches()

    expect(within(rowOf('Limited role')).getByText(LIMITED_BY_EXPERIENCE)).toBeInTheDocument()
    expect(within(rowOf('Normal role')).queryByText(LIMITED_BY_EXPERIENCE)).not.toBeInTheDocument()
  })

  it('treats a missing limitedByExperience field as false', async () => {
    const withoutField = { ...makeMatch({ job: { title: 'Old server role' } }) } as Partial<
      ReturnType<typeof makeMatch>
    >
    delete withoutField.limitedByExperience
    openMatches({ matches: [withoutField as ReturnType<typeof makeMatch>] })
    await waitForMatches()

    expect(within(rowOf('Old server role')).queryByText(LIMITED_BY_EXPERIENCE)).not.toBeInTheDocument()
  })

  it('shortens long requirement lists and shows all on request', async () => {
    const user = userEvent.setup()
    const requirements = ['Req 1', 'Req 2', 'Req 3', 'Req 4', 'Req 5'].map((text) =>
      makeRequirement({ text, result: 'MET', importance: 'MUST' }),
    )
    openMatches({ matches: [makeMatch({ score: 90, requirements })] })
    await waitForMatches()

    const row = rowOf('Backend Engineer')
    expect(within(row).getByText('Req 3')).toBeInTheDocument()
    expect(within(row).queryByText('Req 4')).not.toBeInTheDocument()
    const showAll = within(row).getByRole('button', { name: SHOW_ALL_REQUIREMENTS })
    expect(showAll).toHaveAttribute('aria-expanded', 'false')

    await user.click(showAll)

    expect(within(row).getByText('Req 5')).toBeInTheDocument()
    const fewer = within(row).getByRole('button', { name: SHOW_FEWER_REQUIREMENTS })
    expect(fewer).toHaveAttribute('aria-expanded', 'true')
    await user.click(fewer)
    expect(within(row).queryByText('Req 5')).not.toBeInTheDocument()
  })

  it('marks an out of date row and offers to find matches again', async () => {
    const user = userEvent.setup()
    const { matchesServer } = openMatches({
      matches: [makeMatch({ outdated: true })],
    })
    await waitForMatches()

    expect(within(rowOf('Backend Engineer')).getByText(OUTDATED)).toBeInTheDocument()
    expect(screen.getByText(OUTDATED_TITLE)).toBeInTheDocument()
    expect(screen.getByText(OUTDATED_BODY)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: FIND_MATCHES_AGAIN }))

    await waitFor(() => expect(matchesServer.counts.start).toBe(1), LOAD_WAIT)
  })

  it('goes to the job with the same back state as Explore and returns to For you', async () => {
    const user = userEvent.setup()
    const job = makeJob({ id: 'a'.repeat(24), title: 'Backend Engineer', company: 'Acme' })
    const jobsServer = fakeJobsServer([job])
    const matchesServer = fakeMatchesServer({
      applications: jobsServer.applications,
      matches: [makeMatch({ job: { id: job.id, title: job.title, company: job.company }, score: 90 })],
    })
    const prefs = fakeJobPreferencesServer(makeJobPreferences())
    const keys = fakeAiKeyServer(makeAiKey())
    server.use(
      meSignedIn(),
      ...prefs.handlers,
      ...keys.handlers,
      ...jobsServer.handlers,
      ...matchesServer.handlers,
    )
    const { router } = renderApp('/for-you')
    await waitForMatches()

    await user.click(await screen.findByRole('link', { name: 'Backend Engineer' }, LOAD_WAIT))

    expect(await screen.findByRole('heading', { level: 1, name: 'Backend Engineer' }, LOAD_WAIT)).toBeInTheDocument()
    const back = screen.getByRole('link', { name: 'Back to For you' })
    expect(back).toHaveAttribute('href', '/for-you')
    await user.click(back)
    expect(router.state.location.pathname).toBe('/for-you')
  })

  it('shows hostile text in titles, companies and requirements as plain text', async () => {
    const evilTitle = '<img src=x onerror=alert(1)><b>Boss</b>'
    const evilCompany = '<script>alert(2)</script>'
    const evilRequirement = '<i>Node.js</i> <u>expert</u>'
    openMatches({
      matches: [
        makeMatch({
          job: { title: evilTitle, company: evilCompany, createdBy: { name: '<s>Mallory</s>', profilePicture: null } },
          requirements: [makeRequirement({ text: evilRequirement })],
        }),
      ],
    })
    await waitForMatches()

    for (const text of [evilTitle, evilCompany, evilRequirement, '<s>Mallory</s>']) {
      expect(screen.getByText(text)).toBeInTheDocument()
    }
    expect(document.querySelector('main img, main script, main b, main i, main u, main s')).toBeNull()
  })
})

describe('For you page: states', () => {
  it('announces loading and then shows the matches', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const prefs = fakeJobPreferencesServer(makeJobPreferences())
    const keys = fakeAiKeyServer(makeAiKey())
    const matchesServer = fakeMatchesServer({ matches: [makeMatch({ score: 90 })] })
    server.use(
      meSignedIn(),
      ...prefs.handlers,
      ...keys.handlers,
      http.get('*/api/matches', async () => {
        await gate
        return HttpResponse.json({
          success: true,
          data: { available: true, matches: matchesServer.state.matches, run: matchesServer.state.run },
        })
      }),
    )
    renderApp('/for-you')

    expect(await screen.findByText(`${LOADING}…`, {}, LOAD_WAIT)).toBeInTheDocument()
    release()
    expect(await screen.findByRole('link', { name: 'Backend Engineer' }, LOAD_WAIT)).toBeInTheDocument()
  })

  it('shows a load error with retry', async () => {
    const user = userEvent.setup()
    const prefs = fakeJobPreferencesServer(makeJobPreferences())
    const keys = fakeAiKeyServer(makeAiKey())
    const matchesServer = fakeMatchesServer({ matches: [makeMatch({ score: 90 })] })
    server.use(
      meSignedIn(),
      ...prefs.handlers,
      ...keys.handlers,
      http.get('*/api/matches', () =>
        HttpResponse.json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Could not load' } }, { status: 400 }),
      ),
    )
    renderApp('/for-you')

    expect(await screen.findByRole('alert', {}, LOAD_WAIT)).toHaveTextContent(LOAD_FAILED)
    server.use(...matchesServer.handlers)
    await user.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('link', { name: 'Backend Engineer' }, LOAD_WAIT)).toBeInTheDocument()
  })

  it('asks for job preferences first, linking to that Profile section, and disables Find matches', async () => {
    openMatches({ preferences: null })
    await waitForMatches()

    expect(await screen.findByRole('heading', { name: NO_PREFERENCES_TITLE }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(NO_PREFERENCES_BODY)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: GO_TO_PREFERENCES })).toHaveAttribute('href', '/profile#job-preferences-title')
    expect(screen.getByRole('button', { name: FIND_MATCHES })).toBeDisabled()
  })

  it('asks for a Gemini key, links to AI help, keeps existing matches and disables Find matches', async () => {
    openMatches({ aiKey: null, matches: [makeMatch({ score: 90 })] })
    await waitForMatches()

    expect(await screen.findByText(NO_KEY_TITLE, {}, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(NO_KEY_BODY)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: GO_TO_AI_HELP })).toHaveAttribute('href', '/profile#ai-key-title')
    expect(screen.getByRole('link', { name: 'Backend Engineer' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: FIND_MATCHES })).toBeDisabled()
  })

  it('warns about a refused key, links to AI help, keeps existing matches and disables Find matches', async () => {
    openMatches({ aiKey: makeAiKey({ status: 'REJECTED' }), matches: [makeMatch({ score: 90 })] })
    await waitForMatches()

    expect(await screen.findByText(KEY_REJECTED_TITLE, {}, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(KEY_REJECTED_BODY)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: GO_TO_AI_HELP })).toHaveAttribute('href', '/profile#ai-key-title')
    expect(screen.getByRole('link', { name: 'Backend Engineer' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: FIND_MATCHES })).toBeDisabled()
  })

  it('says when no run has been made yet and starts one from Find matches', async () => {
    const user = userEvent.setup()
    const { matchesServer } = openMatches({ startConsideredJobs: 2 })
    await waitForMatches()

    expect(await screen.findByRole('heading', { name: NEVER_RUN_TITLE }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(NEVER_RUN_BODY)).toBeInTheDocument()
    const button = screen.getByRole('button', { name: FIND_MATCHES })
    expect(button).toBeEnabled()

    await user.click(button)

    await waitFor(() => expect(matchesServer.counts.start).toBe(1), LOAD_WAIT)
    expect(await screen.findByText(readingJobs(2), {}, LOAD_WAIT)).toBeInTheDocument()
    expect(button).toBeDisabled()
  })

  it('says what a complete run means for pressing Find matches again', async () => {
    openMatches({
      run: makeMatchRun({ status: 'COMPLETED', totalJobs: 2, scoredJobs: 2 }),
      matches: [makeMatch({ score: 90 })],
    })
    await waitForMatches()

    expect(screen.getByText(NEXT_JOBS_NOTE)).toBeInTheDocument()
  })

  it('says when nothing suitable was found after a complete run', async () => {
    openMatches({
      run: makeMatchRun({ status: 'COMPLETED', totalJobs: 2, scoredJobs: 2 }),
      matches: [],
    })
    await waitForMatches()

    expect(await screen.findByRole('heading', { name: NO_SUITABLE_TITLE }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(NO_SUITABLE_BODY)).toBeInTheDocument()
    expect(screen.getByText(NEXT_JOBS_NOTE)).toBeInTheDocument()
  })

  it('shows no suitable jobs found when a completed run chose no jobs', async () => {
    openMatches({
      run: makeMatchRun({ status: 'COMPLETED', totalJobs: 0, scoredJobs: 0 }),
      matches: [],
    })
    await waitForMatches()

    expect(await screen.findByRole('heading', { name: NO_SUITABLE_TITLE }, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(NO_SUITABLE_BODY)).toBeInTheDocument()
  })

  it('says no further suitable job was found this time when a completed run chose no jobs and matches stay', async () => {
    openMatches({
      run: makeMatchRun({ status: 'COMPLETED', totalJobs: 0, scoredJobs: 0 }),
      matches: [makeMatch({ score: 90, job: { title: 'Existing match' } })],
    })
    await waitForMatches()

    expect(await screen.findByText(NO_FURTHER_SUITABLE_TITLE, {}, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(NO_FURTHER_SUITABLE_BODY)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Existing match' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: NO_SUITABLE_TITLE })).not.toBeInTheDocument()
  })

  it('says the closest jobs are being read while a run is active before any job is chosen', async () => {
    startClock()
    const { matchesServer } = openMatches({
      run: makeMatchRun({ status: 'PROCESSING', consideredJobs: 100, totalJobs: 0, scoredJobs: 0 }),
    })
    await waitForMatches()

    expect(await screen.findByText(readingJobs(100), {}, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByText(scoredOf(0, 0))).not.toBeInTheDocument()

    matchesServer.state.run = makeMatchRun({
      status: 'PROCESSING',
      consideredJobs: 100,
      totalJobs: 20,
      scoredJobs: 5,
    })
    await advance(2000)

    expect(await screen.findByText(scoredOf(5, 20), {}, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByText(readingJobs(100))).not.toBeInTheDocument()
  })

  it('treats a missing consideredJobs as 0 while reading', async () => {
    const prefs = fakeJobPreferencesServer(makeJobPreferences())
    const keys = fakeAiKeyServer(makeAiKey())
    const runWithoutConsidered = {
      id: '665f1c2e9b1e8a0012345671',
      status: 'QUEUED',
      totalJobs: 0,
      scoredJobs: 0,
      incomplete: false,
      error: null,
      createdAt: '2026-12-21T10:00:00.000Z',
    }
    server.use(
      meSignedIn(),
      ...prefs.handlers,
      ...keys.handlers,
      http.get('*/api/matches', () =>
        HttpResponse.json({
          success: true,
          data: { available: true, matches: [], run: runWithoutConsidered },
        }),
      ),
    )
    renderApp('/for-you')
    await waitForMatches()

    expect(await screen.findByText(readingJobs(0), {}, LOAD_WAIT)).toBeInTheDocument()
  })

  it('says nothingNew after the button when no other job fits right now', async () => {
    const user = userEvent.setup()
    const { matchesServer } = openMatches()
    matchesServer.flags.nothingNew = true
    await waitForMatches()

    await user.click(screen.getByRole('button', { name: FIND_MATCHES }))

    expect(await screen.findByText(NOTHING_NEW_TITLE, {}, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(NOTHING_NEW_BODY)).toBeInTheDocument()
    expect(screen.queryByText(NEVER_RUN_TITLE)).not.toBeInTheDocument()
    expect(matchesServer.counts.start).toBe(1)
    expect(matchesServer.state.run).toBeNull()

    matchesServer.flags.nothingNew = false
    await user.click(screen.getByRole('button', { name: FIND_MATCHES }))
    await waitFor(() => expect(matchesServer.state.run?.status).toBe('QUEUED'), LOAD_WAIT)
    await waitFor(() => expect(screen.queryByText(NOTHING_NEW_TITLE)).not.toBeInTheDocument())
  })

  it('shows what was scored and why an incomplete run stopped', async () => {
    openMatches({
      run: makeMatchRun({
        status: 'COMPLETED',
        totalJobs: 20,
        scoredJobs: 8,
        incomplete: true,
        error: { code: 'RATE_LIMITED', message: matchFailureMessages.RATE_LIMITED ?? '' },
      }),
      matches: [makeMatch({ score: 90 })],
    })
    await waitForMatches()

    const alert = await screen.findByRole('alert', {}, LOAD_WAIT)
    expect(alert).toHaveTextContent(INCOMPLETE_TITLE)
    expect(alert).toHaveTextContent(matchFailureMessages.RATE_LIMITED ?? '')
    expect(screen.getByText(scoredOf(8, 20))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Backend Engineer' })).toBeInTheDocument()
  })

  it.each([
    'AI_KEY_MISSING',
    'AI_KEY_REJECTED',
    'RATE_LIMITED',
    'CANCELLED',
    'TIMEOUT',
    'SCORING_FAILED',
    'QUEUE_UNAVAILABLE',
  ])('shows a failed run for %s with its reason and title', async (code) => {
    openMatches({
      run: makeMatchRun({
        status: 'FAILED',
        totalJobs: 5,
        scoredJobs: 0,
        error: { code, message: `Server said ${code}` },
      }),
      matches: [makeMatch({ score: 90 })],
    })
    await waitForMatches()

    const alert = await screen.findByRole('alert', {}, LOAD_WAIT)
    expect(alert).toHaveTextContent(RUN_ERROR_TITLES[code] ?? '')
    expect(alert).toHaveTextContent(`Server said ${code}`)
    expect(screen.getByRole('link', { name: 'Backend Engineer' })).toBeInTheDocument()
  })

  it('uses our own explanation when a failed run has no message', async () => {
    openMatches({
      run: makeMatchRun({
        status: 'FAILED',
        totalJobs: 5,
        scoredJobs: 0,
        error: { code: 'TIMEOUT', message: '' },
      }),
      matches: [],
    })
    await waitForMatches()

    const alert = await screen.findByRole('alert', {}, LOAD_WAIT)
    expect(alert).toHaveTextContent(ERROR_FALLBACK_BODIES.TIMEOUT ?? '')
  })

  it.each([
    ['PREFERENCES_REQUIRED', 409],
    ['AI_KEY_REQUIRED', 409],
    ['MATCH_LIMIT_REACHED', 429],
    ['MATCHING_UNAVAILABLE', 503],
  ] as const)('shows the POST error %s and keeps the page usable', async (code, status) => {
    const user = userEvent.setup()
    const { matchesServer } = openMatches()
    server.use(http.post('*/api/matches/runs', () => matchesError(status, code, `Server said ${code}`)))
    await waitForMatches()

    await user.click(screen.getByRole('button', { name: FIND_MATCHES }))

    const alert = await screen.findByRole('alert', {}, LOAD_WAIT)
    expect(alert).toHaveTextContent(START_ERROR_TITLES[code] ?? '')
    expect(alert).toHaveTextContent(`Server said ${code}`)
    expect(matchesServer.counts.start).toBe(0)
    expect(screen.getByRole('button', { name: FIND_MATCHES })).toBeInTheDocument()
  })

  it('shows the limit reached message with our explanation when the server sends none', async () => {
    const user = userEvent.setup()
    openMatches({ matches: [makeMatch({ score: 90 })] })
    server.use(http.post('*/api/matches/runs', () => matchesError(429, 'MATCH_LIMIT_REACHED', '')))
    await waitForMatches()

    await user.click(screen.getByRole('button', { name: FIND_MATCHES }))

    const alert = await screen.findByRole('alert', {}, LOAD_WAIT)
    expect(alert).toHaveTextContent(ERROR_FALLBACK_BODIES.MATCH_LIMIT_REACHED ?? '')
    expect(screen.getByRole('link', { name: 'Backend Engineer' })).toBeInTheDocument()
  })

  it('keeps existing matches but offers no Find matches button when matching is unavailable', async () => {
    openMatches({
      available: false,
      matches: [makeMatch({ score: 90, outdated: true })],
      aiKeyAvailable: false,
    })
    await waitForMatches()

    expect(await screen.findByText(UNAVAILABLE_TITLE, {}, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(UNAVAILABLE_BODY)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Backend Engineer' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: FIND_MATCHES })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: FIND_MATCHES_AGAIN })).not.toBeInTheDocument()
  })

  it('refreshes the AI key state after AI_KEY_REJECTED', async () => {
    let keyGets = 0
    const prefs = fakeJobPreferencesServer(makeJobPreferences())
    const matchesServer = fakeMatchesServer({
      matches: [makeMatch({ score: 90 })],
      run: makeMatchRun({
        status: 'FAILED',
        totalJobs: 2,
        scoredJobs: 0,
        error: { code: 'AI_KEY_REJECTED', message: matchFailureMessages.AI_KEY_REJECTED ?? '' },
      }),
    })
    server.use(
      meSignedIn(),
      ...prefs.handlers,
      http.get('*/api/ai-key', () => {
        keyGets += 1
        return HttpResponse.json({
          success: true,
          data: {
            available: true,
            key: keyGets === 1 ? makeAiKey() : makeAiKey({ status: 'REJECTED' }),
          },
        })
      }),
      ...matchesServer.handlers,
    )
    renderApp('/for-you')
    await waitForMatches()

    expect(await screen.findByText(KEY_REJECTED_BODY, {}, LOAD_WAIT)).toBeInTheDocument()
    await waitFor(() => expect(keyGets).toBeGreaterThanOrEqual(2), LOAD_WAIT)
    expect(screen.getByRole('link', { name: 'Backend Engineer' })).toBeInTheDocument()
  })
})

describe('For you page: polling and running', () => {
  it('polls every 2 seconds only while queued or processing and stops when the run ends', async () => {
    startClock()
    const { matchesServer } = openMatches({
      run: makeMatchRun({ status: 'QUEUED', totalJobs: 3, scoredJobs: 0 }),
      matches: [],
    })
    await waitForMatches()
    await waitFor(() => expect(matchesServer.counts.get).toBeGreaterThanOrEqual(1), LOAD_WAIT)

    await advance(1900)
    const before = matchesServer.counts.get
    await advance(200)
    expect(matchesServer.counts.get).toBe(before + 1)

    matchesServer.state.run = makeMatchRun({ status: 'PROCESSING', totalJobs: 3, scoredJobs: 1 })
    await advance(2000)
    expect(matchesServer.counts.get).toBeGreaterThanOrEqual(before + 2)

    matchesServer.state.run = makeMatchRun({ status: 'COMPLETED', totalJobs: 3, scoredJobs: 3 })
    await advance(2000)
    await screen.findByText(NEXT_JOBS_NOTE, {}, LOAD_WAIT)
    const count = matchesServer.counts.get
    await advance(60_000)
    expect(matchesServer.counts.get).toBe(count)
  })

  it('stops polling when the page is left', async () => {
    startClock()
    const { matchesServer, unmount } = openMatches({
      run: makeMatchRun({ status: 'QUEUED', totalJobs: 3, scoredJobs: 0 }),
    })
    await waitForMatches()
    await waitFor(() => expect(matchesServer.counts.get).toBeGreaterThanOrEqual(1), LOAD_WAIT)
    await advance(4100)
    const count = matchesServer.counts.get
    expect(count).toBeGreaterThanOrEqual(2)

    unmount()
    await advance(60_000)
    expect(matchesServer.counts.get).toBe(count)
  })

  it('shows Scored X of Y jobs as a stable polite status, lets matches appear as they finish and keeps focus', async () => {
    startClock()
    const existing = makeMatch({ score: 65, job: { title: 'Good role' } })
    const { matchesServer } = openMatches({
      run: makeMatchRun({ status: 'QUEUED', totalJobs: 3, scoredJobs: 1 }),
      matches: [existing],
    })
    await waitForMatches()

    expect(await screen.findByText(scoredOf(1, 3), {}, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(RUNNING_BODY)).toBeInTheDocument()
    const status = screen.getByText(scoredOf(1, 3)).closest('[role="status"]')
    expect(status).not.toBeNull()
    expect(screen.getByRole('button', { name: FIND_MATCHES })).toBeDisabled()

    const save = within(rowOf('Good role')).getByRole('button', { name: 'Save Good role' })
    act(() => save.focus())
    expect(save).toHaveFocus()

    const fresh = makeMatch({ score: 95, job: { title: 'Brand new strong role' } })
    matchesServer.state.matches.push(fresh)
    matchesServer.state.run = makeMatchRun({ status: 'PROCESSING', totalJobs: 3, scoredJobs: 2 })
    await advance(2000)

    expect(await screen.findByText(scoredOf(2, 3), {}, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByText(scoredOf(2, 3)).closest('[role="status"]')).toBe(status)
    expect(await screen.findByRole('link', { name: 'Brand new strong role' }, LOAD_WAIT)).toBeInTheDocument()
    expect(save).toHaveFocus()
  })
})

describe('For you page: saving, profile links and navigation', () => {
  it('saves a job from this page optimistically, then shows it saved on Explore too', async () => {
    const user = userEvent.setup()
    const job = makeJob({ id: 'a'.repeat(24), title: 'Backend Engineer', company: 'Acme' })
    const jobsServer = fakeJobsServer([job])
    const matchesServer = fakeMatchesServer({
      applications: jobsServer.applications,
      matches: [makeMatch({ score: 90, job: { id: job.id, title: job.title, company: job.company } })],
    })
    const prefs = fakeJobPreferencesServer(makeJobPreferences())
    const keys = fakeAiKeyServer(makeAiKey())
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    server.use(
      meSignedIn(),
      ...prefs.handlers,
      ...keys.handlers,
      ...jobsServer.handlers,
      ...matchesServer.handlers,
      http.post('*/api/applications', async ({ request }) => {
        const { jobId } = (await request.json()) as { jobId: string }
        await gate
        const application = { id: `a${jobId.slice(1)}`, status: 'SAVED' as const }
        jobsServer.applications.set(jobId, application)
        return HttpResponse.json({ success: true, data: { application } }, { status: 201 })
      }),
    )
    const { router } = renderApp('/for-you')
    await waitForMatches()

    const row = rowOf('Backend Engineer')
    await user.click(within(row).getByRole('button', { name: 'Save Backend Engineer' }))

    expect(within(row).getByRole('button', { name: 'Unsave Backend Engineer' })).toBeInTheDocument()
    expect(within(row).getByText('Saved')).toBeInTheDocument()
    release()

    await waitFor(() => expect(jobsServer.applications.has(job.id)).toBe(true), LOAD_WAIT)
    await waitFor(
      () => expect(within(rowOf('Backend Engineer')).getByRole('button', { name: 'Unsave Backend Engineer' })).toBeInTheDocument(),
      LOAD_WAIT,
    )

    await act(() => router.navigate('/explore'))
    await screen.findByRole('list', { name: 'Jobs' }, LOAD_WAIT)
    expect(await screen.findByRole('button', { name: 'Unsave Backend Engineer' }, LOAD_WAIT)).toBeInTheDocument()
  })

  it('un-saves a job from this page and shows it unsaved on Explore too', async () => {
    const user = userEvent.setup()
    const application = { id: 'a'.repeat(24), status: 'SAVED' as const }
    const job = makeJob({ id: 'b'.repeat(24), title: 'Data Analyst', company: 'Acme', application })
    const jobsServer = fakeJobsServer([job])
    const matchesServer = fakeMatchesServer({
      applications: jobsServer.applications,
      matches: [makeMatch({ score: 70, job: { id: job.id, title: job.title, company: job.company } })],
    })
    const prefs = fakeJobPreferencesServer(makeJobPreferences())
    const keys = fakeAiKeyServer(makeAiKey())
    server.use(
      meSignedIn(),
      ...prefs.handlers,
      ...keys.handlers,
      ...jobsServer.handlers,
      ...matchesServer.handlers,
    )
    const { router } = renderApp('/for-you')
    await waitForMatches()

    const row = rowOf('Data Analyst')
    await user.click(within(row).getByRole('button', { name: 'Unsave Data Analyst' }))
    await user.click(await screen.findByRole('button', { name: 'Remove from tracker' }))

    await waitFor(() => expect(jobsServer.deletes).toEqual([application.id]), LOAD_WAIT)
    expect(within(rowOf('Data Analyst')).getByRole('button', { name: 'Save Data Analyst' })).toBeInTheDocument()

    await act(() => router.navigate('/explore'))
    await screen.findByRole('list', { name: 'Jobs' }, LOAD_WAIT)
    expect(await screen.findByRole('button', { name: 'Save Data Analyst' }, LOAD_WAIT)).toBeInTheDocument()
  })

  it('leads to the job preferences section on Profile and focuses its heading', async () => {
    const user = userEvent.setup()
    const { router } = openMatches({ preferences: null })
    await waitForMatches()

    const link = await screen.findByRole('link', { name: GO_TO_PREFERENCES }, LOAD_WAIT)
    expect(link).toHaveAttribute('href', '/profile#job-preferences-title')
    await user.click(link)

    await waitFor(() => expect(router.state.location.pathname).toBe('/profile'), LOAD_WAIT)
    expect(router.state.location.hash).toBe('#job-preferences-title')
    const heading = await screen.findByRole('heading', { name: 'Job preferences' }, LOAD_WAIT)
    await waitFor(() => expect(heading).toHaveFocus(), LOAD_WAIT)
  })

  it('leads to AI help on Profile and focuses its heading', async () => {
    const user = userEvent.setup()
    const { router } = openMatches({ aiKey: null, matches: [makeMatch({ score: 90 })] })
    await waitForMatches()

    const link = await screen.findByRole('link', { name: GO_TO_AI_HELP }, LOAD_WAIT)
    expect(link).toHaveAttribute('href', '/profile#ai-key-title')
    await user.click(link)

    await waitFor(() => expect(router.state.location.pathname).toBe('/profile'), LOAD_WAIT)
    expect(router.state.location.hash).toBe('#ai-key-title')
    const heading = await screen.findByRole('heading', { name: 'AI help' }, LOAD_WAIT)
    await waitFor(() => expect(heading).toHaveFocus(), LOAD_WAIT)
  })

  it('has the For you title and the For you navigation item is current', async () => {
    openMatches({ matches: [makeMatch({ score: 90 })] })
    await waitForMatches()

    expect(document.title).toBe('For you – JobVault')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'For you' })).toHaveAttribute('aria-current', 'page')
  })
})

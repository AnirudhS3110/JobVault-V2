import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, it } from 'vitest'
import { openAddJob } from '@/test/add-job-helpers'
import { fakeAiKeyServer, makeAiKey } from '@/test/ai-key-handlers'
import { meSignedIn } from '@/test/auth-handlers'
import { fakeContributionsServer, makeOwnedJobs } from '@/test/contributions-handlers'
import { expectNoAxeViolations } from '@/test/axe'
import { failureMessages, makeDraft, makeTask, TASK_ID } from '@/test/extraction-handlers'
import { fakeJobPreferencesServer, makeJobPreferences } from '@/test/job-preferences-handlers'
import { exploreFails, fakeJobsServer, jobDetailNotFound, makeJob, makeJobs } from '@/test/jobs-handlers'
import { fakeMatchesServer, makeMatch, makeMatchRun, makeRequirement } from '@/test/matches-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'
import { appId, track } from '@/test/tracker-fixtures'

// The other pages' automated accessibility checks (docs/DECISIONS.md V3), next to the first group in accessibility.test.tsx.
// Structure, names, roles, ARIA and landmarks only: jsdom cannot judge colour, so contrast is checked in the browser.
// axe walks the whole document, which takes a moment in jsdom, and a page has to load first.
const SLOW = 30_000
const LOAD_WAIT = { timeout: 5000 }
const GIVE_UP_WAIT = { timeout: 8000 }

const TASK_PATH = `/jobs/new?task=${TASK_ID}`
const OWNED_ID = '000000000000000000000001'
const THEIRS_ID = 'b'.repeat(24)

beforeEach(() => {
  server.use(meSignedIn())
})

describe('Explore', () => {
  it('finds nothing in the list', async () => {
    server.use(...fakeJobsServer([makeJob({ id: 'a'.repeat(24), title: 'Backend Engineer', skills: ['Node.js', 'MongoDB'] }), ...makeJobs(2)]).handlers)
    renderApp('/explore')
    await screen.findByRole('list', { name: 'Jobs' }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing in the filter panel with counts, slider and date choices', async () => {
    const fake = fakeJobsServer([makeJob({ id: 'a'.repeat(24), title: 'Backend Engineer', skills: ['Node.js', 'MongoDB'] }), ...makeJobs(2)], {
      filters: {
        department: [{ value: 'SOFTWARE_ENGINEERING', count: 2 }],
        workMode: [{ value: 'REMOTE', count: 1 }],
        site: [{ value: 'LINKEDIN', count: 2 }, { value: 'OTHER', count: 1 }],
        experience: { count: 2 },
        location: [{ value: 'Bengaluru', count: 1 }],
        jobType: [{ value: 'FULL_TIME', count: 2 }],
        salary: [{ value: '6-10', count: 1 }],
        stipend: [{ value: 'UNPAID', count: 1 }],
        duration: [{ value: '6', count: 1 }],
        skill: [{ value: 'React', count: 2 }],
        postedWithin: [{ value: '7', count: 2 }],
        openOnly: { count: 2 },
      },
    })
    server.use(...fake.handlers)
    renderApp('/explore?department=SOFTWARE_ENGINEERING&experience=3')
    await screen.findByRole('checkbox', { name: /Software Engineering/ }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing when no job matches the search', async () => {
    server.use(...fakeJobsServer(makeJobs(2)).handlers)
    renderApp('/explore?q=nothing-matches-this')
    await screen.findByRole('heading', { name: /No jobs match/ }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing in the empty state', async () => {
    server.use(...fakeJobsServer([]).handlers)
    renderApp('/explore')
    await screen.findByRole('heading', { name: 'No public jobs yet' }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing in the error state', async () => {
    server.use(exploreFails(), ...fakeJobsServer(makeJobs(2)).handlers)
    renderApp('/explore')
    await screen.findByRole('alert', {}, GIVE_UP_WAIT)

    await expectNoAxeViolations()
  }, SLOW)
})

describe('Job page', () => {
  function openJob(id: string) {
    const fake = fakeContributionsServer(makeOwnedJobs(2), [makeJob({ id: THEIRS_ID, title: 'Theirs', visibility: 'PUBLIC' })])
    server.use(...fake.handlers)
    renderApp(`/jobs/${id}`)
  }

  it('finds nothing on a job the person owns (with its edit, visibility and delete actions)', async () => {
    openJob(OWNED_ID)
    await screen.findByRole('heading', { level: 1, name: 'Job 1' }, LOAD_WAIT)
    await screen.findByRole('link', { name: 'Edit Job 1' }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing on somebody else’s job', async () => {
    openJob(THEIRS_ID)
    await screen.findByRole('heading', { level: 1, name: 'Theirs' }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing on a job that is not available', async () => {
    server.use(jobDetailNotFound())
    renderApp('/jobs/665f1c2e9b1e8a0012345678')
    await screen.findByRole('heading', { name: "This job isn't available" }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)
})

describe('Tracker', () => {
  function openTracker(setup: (fake: ReturnType<typeof fakeJobsServer>, jobs: ReturnType<typeof makeJobs>) => void, path = '/tracker') {
    const jobs = makeJobs(4)
    const fake = fakeJobsServer(jobs)
    setup(fake, jobs)
    server.use(...fake.handlers)
    renderApp(path)
  }

  it('finds nothing in the table', async () => {
    openTracker((fake, [a, b, c, d]) => {
      track(fake, a!, 'SAVED', { notes: 'Ask about the team' })
      track(fake, b!, 'APPLIED')
      track(fake, c!, 'INTERVIEW')
      track(fake, d!, 'REJECTED')
    })
    await screen.findByRole('region', { name: 'Tracked jobs' }, LOAD_WAIT)
    await screen.findByRole('button', { name: 'Interview: 1 job' }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing on the empty tracker', async () => {
    openTracker(() => undefined)
    await screen.findByRole('heading', { name: 'Nothing in your tracker yet' }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing in the open side sheet', async () => {
    openTracker((fake, [a]) => track(fake, a!, 'APPLIED', { id: appId(1), notes: 'Sent CV', appliedAt: '2026-12-03T00:00:00.000Z' }), `/tracker?application=${appId(1)}`)
    const sheet = await screen.findByRole('dialog', {}, LOAD_WAIT)
    await within(sheet).findByLabelText('Notes', {}, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing when jobs have been hidden or removed by their poster', async () => {
    openTracker((fake, [a, b, c]) => {
      track(fake, a!, 'APPLIED', { notes: 'Call Sam on Monday' })
      track(fake, b!, 'APPLIED')
      track(fake, c!, 'APPLIED')
      fake.unavailable.set(a!.id, { state: 'HIDDEN_BY_POSTER', reason: null })
      fake.unavailable.set(b!.id, { state: 'REMOVED', reason: 'FAKE_OR_MISLEADING' })
      fake.unavailable.set(c!.id, { state: 'REMOVED', reason: 'REMOVED_BY_CREATOR' })
    })
    await screen.findByText('This job is no longer shared with you', {}, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing in the side sheet of a job that is not available', async () => {
    openTracker((fake, [a]) => {
      track(fake, a!, 'APPLIED', { id: appId(1), notes: 'Call Sam on Monday' })
      fake.unavailable.set(a!.id, { state: 'HIDDEN_BY_POSTER', reason: null })
    }, `/tracker?application=${appId(1)}`)
    const sheet = await screen.findByRole('dialog', {}, LOAD_WAIT)
    await within(sheet).findAllByText('This job is no longer shared with you', {}, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)
})

describe('My contributions', () => {
  function openContributions(path = '/contributions') {
    const theirs = makeJob({ id: THEIRS_ID, title: 'Theirs', visibility: 'PUBLIC' })
    server.use(...fakeContributionsServer(makeOwnedJobs(3, (index) => (index === 1 ? 'PRIVATE' : 'PUBLIC')), [theirs]).handlers)
    renderApp(path)
  }

  it('finds nothing in the list', async () => {
    openContributions()
    await screen.findByRole('list', { name: 'Your jobs' }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing in the open delete dialog', async () => {
    openContributions()
    const list = await screen.findByRole('list', { name: 'Your jobs' }, LOAD_WAIT)
    await userEvent.click(within(list).getByRole('button', { name: /More actions for Job 1/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete…' }))
    await screen.findByRole('alertdialog', { name: 'Delete “Job 1”?' })

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing in the open visibility confirmation', async () => {
    openContributions()
    const list = await screen.findByRole('list', { name: 'Your jobs' }, LOAD_WAIT)
    await userEvent.click(within(list).getByRole('button', { name: 'Make private: Job 1' }))
    await screen.findByRole('alertdialog', { name: 'Make “Job 1” private?' })

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing on the edit page', async () => {
    openContributions(`/contributions/${OWNED_ID}/edit`)
    await screen.findByRole('heading', { level: 1 }, LOAD_WAIT)
    await screen.findByLabelText(/Job title/, {}, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing on the edit page of a job that does not exist', async () => {
    openContributions(`/contributions/${'c'.repeat(24)}/edit`)
    await screen.findByRole('heading', { name: "This job isn't available" }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing on the edit page of a job that is not the person’s', async () => {
    openContributions(`/contributions/${THEIRS_ID}/edit`)
    await screen.findByRole('heading', { name: "You can't edit this job" }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)
})

describe('Add job', () => {
  it('finds nothing at the start (the link form)', async () => {
    openAddJob('/jobs/new')
    await screen.findByLabelText('Link to the job posting', {}, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing while the posting is being read', async () => {
    const stuck = Array.from({ length: 80 }, () => ({ status: 'PROCESSING' as const, stage: 'OPENING_PAGE' }))
    openAddJob(TASK_PATH, { script: stuck }, (fake) => fake.seed(makeTask({ status: 'PROCESSING', stage: 'OPENING_PAGE' }), 0))
    await screen.findByRole('list', { name: 'Steps' }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing when reading failed', async () => {
    openAddJob(TASK_PATH, { script: [], outcome: { kind: 'failed', code: 'ACCESS_RESTRICTED' } }, (fake) =>
      fake.seed(makeTask({ status: 'FAILED', stage: 'FAILED', error: { code: 'ACCESS_RESTRICTED', message: failureMessages.ACCESS_RESTRICTED ?? '' } })),
    )
    await screen.findByText(failureMessages.ACCESS_RESTRICTED ?? '', {}, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing when reading failed for want of a key (the notice, the key card and the form)', async () => {
    openAddJob(
      TASK_PATH,
      { script: [], outcome: { kind: 'failed', code: 'AI_KEY_REJECTED' } },
      (fake) => fake.seed(makeTask({ status: 'FAILED', stage: 'FAILED', error: { code: 'AI_KEY_REJECTED', message: failureMessages.AI_KEY_REJECTED ?? '' } })),
      fakeAiKeyServer(makeAiKey({ status: 'REJECTED' })).handlers,
    )
    await screen.findByText(failureMessages.AI_KEY_REJECTED ?? '', {}, LOAD_WAIT)
    await screen.findByRole('heading', { name: 'Google refused your Gemini API key' }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing at the start without a key (the key card and entering by hand)', async () => {
    openAddJob('/jobs/new', {}, undefined, fakeAiKeyServer(null).handlers)
    await screen.findByRole('heading', { name: 'Add your Gemini key to read job links' }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing in the review form of a draft', async () => {
    openAddJob(TASK_PATH, {}, (fake) => fake.seed(makeTask({ status: 'COMPLETED', stage: 'COMPLETED', extractedData: makeDraft({ usedAi: true }) })))
    await screen.findByRole('heading', { name: 'Check the details' }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing in the form for entering a job by hand', async () => {
    openAddJob('/jobs/new?mode=manual')
    await screen.findByRole('heading', { name: 'Enter a job by hand' }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing in the manual form opened because a site is restricted', async () => {
    openAddJob('/jobs/new?mode=manual&url=https%3A%2F%2Frestricted.example%2Fjobs%2Fview%2F1')
    await screen.findByRole('heading', { name: 'Enter a job by hand' }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)
})

describe('For you', () => {
  function useForYou({
    preferences = makeJobPreferences(),
    available = true,
    matches = [makeMatch({ score: 90 })],
    run = null,
  }: {
    preferences?: ReturnType<typeof makeJobPreferences> | null
    available?: boolean
    matches?: ReturnType<typeof makeMatch>[]
    run?: ReturnType<typeof makeMatchRun> | null
  } = {}) {
    const prefs = fakeJobPreferencesServer(preferences)
    const keys = fakeAiKeyServer(makeAiKey())
    const matchesServer = fakeMatchesServer({ available, matches, run })
    server.use(...prefs.handlers, ...keys.handlers, ...matchesServer.handlers)
  }

  it('finds nothing in the list, with requirements and an open weaker group', async () => {
    useForYou({
      matches: [
        makeMatch({
          score: 92,
          requirements: [
            makeRequirement({ text: 'Node.js', importance: 'MUST', result: 'MET' }),
            makeRequirement({ text: 'Docker', importance: 'NICE', result: 'PARTLY' }),
            makeRequirement({ text: 'AWS', importance: 'MUST', result: 'MISSING' }),
          ],
        }),
        makeMatch({ score: 74, job: { title: 'Good role' } }),
        makeMatch({ score: 40, job: { title: 'Weaker role' } }),
        makeMatch({ score: null, job: { title: 'Unscored role' }, requirements: [] }),
      ],
    })
    renderApp('/for-you')
    await screen.findByRole('heading', { level: 1, name: 'For you' }, LOAD_WAIT)
    const showWeaker = await screen.findByRole('button', { name: 'Show weaker matches' }, LOAD_WAIT)
    await userEvent.click(showWeaker)
    await screen.findByRole('link', { name: 'Weaker role' }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing with no preferences', async () => {
    useForYou({ preferences: null, matches: [] })
    renderApp('/for-you')
    await screen.findByRole('heading', { name: 'Save your job preferences first' }, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing while a run is going', async () => {
    useForYou({ run: makeMatchRun({ status: 'PROCESSING', totalJobs: 4, scoredJobs: 2 }) })
    renderApp('/for-you')
    await screen.findByText('Scored 2 of 4 jobs', {}, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing when matching is unavailable but matches exist', async () => {
    useForYou({ available: false })
    renderApp('/for-you')
    await screen.findByText('Matching is not available right now', {}, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)

  it('finds nothing when a run failed', async () => {
    useForYou({
      run: makeMatchRun({
        status: 'FAILED',
        error: { code: 'TIMEOUT', message: 'Scoring did not finish in time.' },
      }),
    })
    renderApp('/for-you')
    await screen.findByText('Scoring did not finish in time.', {}, LOAD_WAIT)

    await expectNoAxeViolations()
  }, SLOW)
})

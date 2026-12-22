import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { meSignedIn } from '@/test/auth-handlers'
import { setViewport } from '@/test/browser-stubs'
import { fakeJobsServer, makeJobs } from '@/test/jobs-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'
import { appId, track } from '@/test/tracker-fixtures'

const LOAD_WAIT = { timeout: 3000 }
const PHONE = 390

const cardList = () => screen.getByRole('list', { name: 'Tracked jobs' })
const cardTitles = () =>
  within(cardList())
    .getAllByRole('listitem')
    .map((card) => within(card).getAllByRole('link')[0]?.textContent ?? '')
const cardOf = (title: string) => {
  const card = within(cardList())
    .getAllByRole('listitem')
    .find((item) => within(item).queryByRole('link', { name: title }))
  if (!card) throw new Error(`No card for "${title}"`)
  return card
}

/** Three jobs: Job 1 and Job 2 are Saved, Job 3 is Applied. The default order is Job 2, Job 3, Job 1. */
function openCards() {
  const jobs = makeJobs(3)
  const fake = fakeJobsServer(jobs)
  track(fake, jobs[0]!, 'SAVED', { id: appId(1), statusUpdatedAt: '2026-12-10T10:00:00.000Z' })
  track(fake, jobs[1]!, 'SAVED', { id: appId(2), statusUpdatedAt: '2026-12-12T10:00:00.000Z' })
  track(fake, jobs[2]!, 'APPLIED', { id: appId(3), statusUpdatedAt: '2026-12-11T10:00:00.000Z' })
  server.use(meSignedIn(), ...fake.handlers)
  setViewport(PHONE)
  return { fake, jobs, ...renderApp('/tracker') }
}

async function loaded() {
  await waitFor(() => expect(cardTitles()).toHaveLength(3), LOAD_WAIT)
}

describe('tracker cards on a phone', () => {
  it('shows cards instead of the wide table below 768 px', async () => {
    openCards()
    await loaded()

    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(within(cardList()).getAllByRole('listitem')).toHaveLength(3)
  })

  it('keeps the table at 768 px and wider', async () => {
    const jobs = makeJobs(1)
    const fake = fakeJobsServer(jobs)
    track(fake, jobs[0]!, 'SAVED', { id: appId(1) })
    server.use(meSignedIn(), ...fake.handlers)
    setViewport(768)
    renderApp('/tracker')

    expect(await screen.findByRole('table', {}, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Tracked jobs' })).not.toBeInTheDocument()
  })

  it('sorts the cards from the Sort by select in both directions and back to the default order', async () => {
    const user = userEvent.setup()
    openCards()
    await loaded()
    expect(cardTitles()).toEqual(['Job 2', 'Job 3', 'Job 1'])

    const select = screen.getByRole('combobox', { name: 'Sort by' })
    await user.selectOptions(select, 'title:asc')
    expect(cardTitles()).toEqual(['Job 1', 'Job 2', 'Job 3'])

    await user.selectOptions(select, 'title:desc')
    expect(cardTitles()).toEqual(['Job 3', 'Job 2', 'Job 1'])

    await user.selectOptions(select, '')
    expect(cardTitles()).toEqual(['Job 2', 'Job 3', 'Job 1'])
  })

  it('ticks cards and moves the ticked ones together from Manage selected', async () => {
    const user = userEvent.setup()
    const { fake } = openCards()
    await loaded()

    await user.click(screen.getByRole('checkbox', { name: 'Select Job 1' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Job 2' }))
    expect(screen.getByText('2 selected')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Manage selected/ }))
    await screen.findByRole('menuitem', { name: 'Status' })
    // Down to Status, right to open it (Saved has focus), three more down is Interview.
    await user.keyboard('{ArrowDown}{ArrowRight}{ArrowDown}{ArrowDown}{ArrowDown}{Enter}')

    await waitFor(() => expect(fake.patches).toHaveLength(2), LOAD_WAIT)
    expect(fake.patches.map((patch) => patch.body)).toEqual([{ status: 'INTERVIEW' }, { status: 'INTERVIEW' }])
    await waitFor(() => expect(within(cardOf('Job 1')).getByText('Interview')).toBeInTheDocument(), LOAD_WAIT)
    expect(within(cardOf('Job 2')).getByText('Interview')).toBeInTheDocument()
  })

  it('moves one card from its status menu, marking it busy until the server answers and landed afterwards', async () => {
    const user = userEvent.setup()
    const { fake } = openCards()
    await loaded()
    let release: () => void = () => undefined
    fake.hooks.beforePatch = () =>
      new Promise<void>((resolve) => {
        release = resolve
      })

    await user.click(screen.getByRole('button', { name: 'Change status of Job 1' }))
    await user.click(await screen.findByRole('menuitemradio', { name: 'Offer' }))

    const card = document.querySelector(`[data-application="${appId(1)}"]`) as HTMLElement
    expect(card).toHaveAttribute('aria-busy', 'true')
    expect(within(card).getByText('Offer')).toBeInTheDocument()

    release()
    await waitFor(() => expect(card).toHaveAttribute('data-landed', 'true'), LOAD_WAIT)
    expect(fake.patches[0]).toEqual({ id: appId(1), body: { status: 'OFFER' } })
  })

  it('removes a card after the confirmation question', async () => {
    const user = userEvent.setup()
    const { fake } = openCards()
    await loaded()

    await user.click(screen.getByRole('button', { name: 'Change status of Job 1' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Remove from tracker' }))

    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText(/deletes its status, notes and dates/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Remove from tracker' }))

    await waitFor(() => expect(fake.deletes).toEqual([appId(1)]), LOAD_WAIT)
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Job 1' })).not.toBeInTheDocument(), LOAD_WAIT)
  })

  it('opens the record when a card title is chosen', async () => {
    const user = userEvent.setup()
    const { router } = openCards()
    await loaded()

    await user.click(screen.getByRole('link', { name: 'Job 1' }))

    expect(router.state.location.search).toBe(`?application=${appId(1)}`)
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })
})

import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { AI_STUDIO_URL, GET_KEY, KEY_INVALID, KEY_REMOVED, KEY_SAVED, OFFER_TITLE, READ_AGAIN, REJECTED_TITLE, SECTION_LOAD_FAILED } from '@/features/ai-key/ai-key-copy'
import { LOAD_WAIT, openAddJob } from '@/test/add-job-helpers'
import { fakeAiKeyServer, makeAiKey } from '@/test/ai-key-handlers'
import { meSignedIn } from '@/test/auth-handlers'
import { expectNoAxeViolations } from '@/test/axe'
import { makeDraft, makeTask, PAGE_URL, TASK_ID } from '@/test/extraction-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

const KEY = 'fake-gemini-key-000000009z8y'
const keyField = () => screen.findByLabelText('Gemini API key', undefined, LOAD_WAIT)

async function saveKey(user: ReturnType<typeof userEvent.setup>, value: string) {
  await user.type(await keyField(), value)
  await user.click(screen.getByRole('button', { name: 'Save key' }))
}

// axe walks the whole document, which takes a moment in jsdom.
const SLOW = 20_000

describe('on the Add job page', () => {
  function open(initial: Parameters<typeof fakeAiKeyServer>[0] = null) {
    const keys = fakeAiKeyServer(initial)
    server.use(...keys.handlers)
    return { keys, ...openAddJob() }
  }

  it('offers a link to Google AI Studio and a masked field, next to a link form that works without them', async () => {
    open()

    expect(await screen.findByRole('heading', { name: OFFER_TITLE }, LOAD_WAIT)).toBeInTheDocument()
    const link = screen.getByRole('link', { name: new RegExp(GET_KEY) })
    expect(link).toHaveAttribute('href', AI_STUDIO_URL)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(await keyField()).toHaveAttribute('type', 'password')
    expect(screen.getByRole('button', { name: 'Read the posting' })).toBeEnabled()
  })

  it('has no accessibility violations', async () => {
    open()
    await keyField()

    await expectNoAxeViolations()
  }, SLOW)

  it('saves the pasted key, hides the offer and keeps the key nowhere in the cache', async () => {
    const { keys, queryClient } = open()

    await saveKey(userEvent.setup(), `  ${KEY} `)

    expect(await screen.findByText(KEY_SAVED)).toBeInTheDocument()
    expect(keys.saved).toEqual([KEY])
    await waitFor(() => expect(screen.queryByRole('heading', { name: OFFER_TITLE })).not.toBeInTheDocument())
    await waitFor(() => {
      const cached = [...queryClient.getMutationCache().getAll(), ...queryClient.getQueryCache().getAll()].map((entry) => entry.state)
      expect(JSON.stringify(cached)).not.toContain(KEY)
    })
  })

  it('shows on the field why a key was not saved, until it is edited', async () => {
    const { keys } = open()
    const user = userEvent.setup()

    await saveKey(user, 'short')
    expect(await screen.findByText(KEY_INVALID)).toBeInTheDocument()

    await user.clear(await keyField())
    await saveKey(user, 'refused-gemini-key-00000000')
    expect(await screen.findByText(/Google did not accept this API key/)).toBeInTheDocument()
    expect(await keyField()).toBeInvalid()
    expect(keys.saved).toEqual([])

    await user.type(await keyField(), 'x')
    expect(screen.queryByText(/Google did not accept/)).not.toBeInTheDocument()
  })

  it('warns about a key Google refused', async () => {
    open(makeAiKey({ status: 'REJECTED' }))

    expect(await screen.findByRole('heading', { name: REJECTED_TITLE }, LOAD_WAIT)).toBeInTheDocument()
  })

  it('stays out of the way when the state cannot be loaded', async () => {
    server.use(http.get('*/api/ai-key', () => HttpResponse.json({ success: false, error: { code: 'X', message: 'x' } }, { status: 400 })))
    openAddJob()

    expect(await screen.findByRole('button', { name: 'Read the posting' }, LOAD_WAIT)).toBeEnabled()
    expect(screen.queryByLabelText('Gemini API key')).not.toBeInTheDocument()
  })
})

describe('on a draft with gaps', () => {
  function openDraft(initial: Parameters<typeof fakeAiKeyServer>[0], data = makeDraft({ company: null })) {
    server.use(...fakeAiKeyServer(initial).handlers)
    return openAddJob(`/jobs/new?task=${TASK_ID}`, { outcome: { kind: 'completed', data } }, (fake) => fake.seed(makeTask()))
  }
  const review = () => screen.findByRole('heading', { name: 'Check the details' }, LOAD_WAIT)

  it('offers to add a key, then to read the same link again', async () => {
    const { fake } = openDraft(null)
    const user = userEvent.setup()
    await review()

    await saveKey(user, KEY)
    await user.click(await screen.findByRole('button', { name: READ_AGAIN }))

    await waitFor(() => expect(fake.submitted).toEqual([PAGE_URL]))
  })

  it.each([
    ['nothing is missing', null, makeDraft()],
    ['AI already helped', null, makeDraft({ company: null, usedAi: true })],
    ['a working key was there when the page was read', makeAiKey(), makeDraft({ company: null })],
  ])('offers nothing when %s', async (_name, key, data) => {
    openDraft(key, data)
    await review()
    await new Promise((resolve) => setTimeout(resolve, 100))

    expect(screen.queryByRole('heading', { name: OFFER_TITLE })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: READ_AGAIN })).not.toBeInTheDocument()
  })
})

describe('on the profile page', () => {
  async function openProfile(initial: Parameters<typeof fakeAiKeyServer>[0] = null) {
    const keys = fakeAiKeyServer(initial)
    server.use(meSignedIn(), ...keys.handlers)
    renderApp('/profile')
    return { keys, section: await screen.findByRole('region', { name: 'AI help' }, LOAD_WAIT) }
  }

  it('shows which key is saved, never the key, and replaces it', async () => {
    const { keys, section } = await openProfile(makeAiKey())
    const user = userEvent.setup()
    expect(section).toHaveTextContent('•••• 1a2b')
    expect(section).toHaveTextContent('Saved 15 Dec 2026')
    expect(within(section).queryByLabelText('Gemini API key')).not.toBeInTheDocument()

    await user.click(within(section).getByRole('button', { name: 'Replace key' }))
    await saveKey(user, KEY)

    await waitFor(() => expect(section).toHaveTextContent('•••• 9z8y'))
    expect(within(section).queryByLabelText('Gemini API key')).not.toBeInTheDocument()
    expect(keys.saved).toEqual([KEY])
  })

  it('has no accessibility violations with the form open', async () => {
    const { section } = await openProfile(makeAiKey({ status: 'REJECTED' }))
    await userEvent.click(within(section).getByRole('button', { name: 'Replace key' }))
    await keyField()

    await expectNoAxeViolations()
  }, SLOW)

  it('removes the key only after asking, and then offers to add one', async () => {
    const { keys, section } = await openProfile(makeAiKey({ status: 'REJECTED' }))
    const user = userEvent.setup()
    expect(section).toHaveTextContent(REJECTED_TITLE)

    await user.click(within(section).getByRole('button', { name: 'Remove key' }))
    expect(keys.state.key).not.toBeNull()
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove key' }))

    expect(await screen.findByText(KEY_REMOVED)).toBeInTheDocument()
    expect(keys.state.key).toBeNull()
    expect(await keyField()).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'AI help' })).toHaveFocus())
  })

  it('says so, with a retry, when the state cannot be loaded', async () => {
    server.use(meSignedIn(), http.get('*/api/ai-key', () => HttpResponse.json({ success: false, error: { code: 'X', message: 'Nope' } }, { status: 400 })))
    renderApp('/profile')

    expect(await screen.findByText(SECTION_LOAD_FAILED, undefined, LOAD_WAIT)).toBeInTheDocument()
    server.use(...fakeAiKeyServer(makeAiKey()).handlers)
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('•••• 1a2b')).toBeInTheDocument()
  })
})

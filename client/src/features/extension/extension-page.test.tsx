import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOAD_WAIT } from '@/test/add-job-helpers'
import { meSignedIn } from '@/test/auth-handlers'
import { expectNoAxeViolations } from '@/test/axe'
import { server } from '@/test/msw-server'
import { fakePendingServer } from '@/test/pending-handlers'
import { renderApp } from '@/test/render'

vi.setConfig({ testTimeout: 20_000 })

const ID = 'dkbeagedmaoafbmjlfebanbjnopghmdc'
const INSTALLED = 'The extension is installed'

/** The browser with the extension: it answers its version. */
function installExtension() {
  const sendMessage = vi.fn((id: string, message: unknown, respond: (answer: unknown) => void) => {
    respond(id === ID && (message as { type: string }).type === 'GET_VERSION' ? { version: '0.1.0' } : undefined)
  })
  vi.stubGlobal('chrome', { runtime: { sendMessage } })
  return sendMessage
}

async function openPage() {
  server.use(meSignedIn(), ...fakePendingServer([]).handlers)
  const view = renderApp('/extension')
  await screen.findByRole('heading', { level: 1, name: 'Get the extension' }, LOAD_WAIT)
  return view
}

afterEach(() => vi.unstubAllGlobals())

describe('Get the extension page', () => {
  it('has the download, the address of the extensions page to copy and the steps in order', async () => {
    await openPage()
    await waitFor(() => expect(document.title).toBe('Get the extension – JobVault'))

    const steps = within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem')
    expect(steps.map((step) => within(step).getByRole('heading').textContent)).toEqual([
      'Download and unzip',
      'Open the extensions page',
      'Load the folder',
    ])
    const download = within(steps[0]!).getByRole('link', { name: 'Download the extension' })
    expect(download).toHaveAttribute('href', '/downloads/jobvault-extension.zip')
    expect(download).toHaveAttribute('download')
    expect(steps[1]).toHaveTextContent('Developer mode')
    expect(steps[2]).toHaveTextContent('Load unpacked')

    const user = userEvent.setup()
    await user.click(within(steps[1]!).getByRole('button', { name: 'Copy chrome://extensions' }))
    expect(await navigator.clipboard.readText()).toBe('chrome://extensions')
  })

  it('says for which browsers it is, and that LinkedIn may limit an account', async () => {
    await openPage()
    expect(screen.getByText(/Chrome and Brave on a computer/)).toBeInTheDocument()
    expect(screen.getByText(/LinkedIn.s rules do not allow/)).toHaveTextContent('may limit your account')
  })

  it('does not say it is installed when the browser has no extension', async () => {
    await openPage()
    expect(await screen.findByText('Not installed in this browser yet.')).toBeInTheDocument()
    expect(screen.queryByText(INSTALLED)).not.toBeInTheDocument()
  })

  it('does not say it is installed when the browser knows no such extension', async () => {
    vi.stubGlobal('chrome', { runtime: { sendMessage: (_id: string, _message: unknown, respond: (answer?: unknown) => void) => respond() } })
    await openPage()
    expect(await screen.findByText('Not installed in this browser yet.')).toBeInTheDocument()
  })

  it('notices the extension when the person comes back from the extensions page, and says what to do next', async () => {
    await openPage()
    await screen.findByText('Not installed in this browser yet.')
    installExtension()
    act(() => void window.dispatchEvent(new Event('focus')))

    expect(await screen.findByText(INSTALLED)).toBeInTheDocument()
    expect(screen.queryByText('Not installed in this browser yet.')).not.toBeInTheDocument()
    expect(screen.getByText(/Start scan/)).toBeInTheDocument()
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Pending posts' })).toHaveAttribute('href', '/pending')
    expect(screen.getByText(/To update/)).toBeInTheDocument()
  })

  it('has no accessibility problems, with and without the extension', async () => {
    const { container } = await openPage()
    await screen.findByText('Not installed in this browser yet.')
    await expectNoAxeViolations(container)
    installExtension()
    act(() => void window.dispatchEvent(new Event('focus')))
    await screen.findByText(INSTALLED)
    await expectNoAxeViolations(container)
  })
})

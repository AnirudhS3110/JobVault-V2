import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InstallAppSection } from '@/features/install/install-app-section'
import { captureInstallPrompt, getInstallState, promptInstall } from '@/features/install/install-prompt'

const originalMatchMedia = window.matchMedia.bind(window)
const originalUserAgent = Object.getOwnPropertyDescriptor(window.navigator, 'userAgent')
const originalMaxTouchPoints = Object.getOwnPropertyDescriptor(window.navigator, 'maxTouchPoints')
const originalStandalone = Object.getOwnPropertyDescriptor(window.navigator, 'standalone')

function setNavigatorProperty(key: 'userAgent' | 'maxTouchPoints' | 'standalone', value: string | number | boolean) {
  Object.defineProperty(window.navigator, key, { configurable: true, value })
}

function installPromptEvent(prompt = vi.fn(() => Promise.resolve())) {
  const event = new Event('beforeinstallprompt', { cancelable: true })
  Object.defineProperty(event, 'prompt', { value: prompt })
  Object.defineProperty(event, 'userChoice', { value: Promise.resolve({ outcome: 'accepted', platform: 'web' }) })
  return { event, prompt }
}

afterEach(() => {
  window.dispatchEvent(new Event('appinstalled'))
  window.matchMedia = originalMatchMedia
  for (const [key, descriptor] of [
    ['userAgent', originalUserAgent],
    ['maxTouchPoints', originalMaxTouchPoints],
    ['standalone', originalStandalone],
  ] as const) {
    if (descriptor) Object.defineProperty(window.navigator, key, descriptor)
    else Reflect.deleteProperty(window.navigator, key)
  }
})

describe('InstallAppSection', () => {
  it('offers an Install app button when the browser offers installing, and uses the event once', async () => {
    captureInstallPrompt()
    const { event, prompt } = installPromptEvent()
    window.dispatchEvent(event)
    const user = userEvent.setup()
    render(<InstallAppSection />)

    expect(screen.getByRole('heading', { level: 2, name: 'Install app' })).toBeInTheDocument()
    expect(screen.getByText(/Android/)).toHaveTextContent(/share/i)
    const button = screen.getByRole('button', { name: 'Install app' })
    await user.click(button)

    expect(prompt).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Install app' })).not.toBeInTheDocument())
    expect(screen.getByText('Open the browser menu.')).toBeInTheDocument()

    await promptInstall()
    expect(prompt).toHaveBeenCalledTimes(1)
  })

  it('forgets the saved prompt when the app is installed', () => {
    captureInstallPrompt()
    window.dispatchEvent(installPromptEvent().event)
    render(<InstallAppSection />)
    expect(screen.getByRole('button', { name: 'Install app' })).toBeInTheDocument()

    act(() => {
      window.dispatchEvent(new Event('appinstalled'))
    })
    expect(screen.queryByRole('button', { name: 'Install app' })).not.toBeInTheDocument()
    expect(screen.getByText('Open the browser menu.')).toBeInTheDocument()
  })

  it('shows iPhone and iPad steps, including iPadOS reporting itself as a Mac with touch', () => {
    setNavigatorProperty('userAgent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15')
    setNavigatorProperty('maxTouchPoints', 5)
    const { rerender } = render(<InstallAppSection />)
    expect(screen.queryByRole('button', { name: 'Install app' })).not.toBeInTheDocument()
    expect(screen.getByText('Tap Share.')).toBeInTheDocument()
    expect(screen.getByText('Choose Add to Home Screen.')).toBeInTheDocument()

    setNavigatorProperty('userAgent', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15')
    rerender(<InstallAppSection />)
    expect(screen.getByText('Tap Share.')).toBeInTheDocument()
    expect(screen.getByText('Choose Add to Home Screen.')).toBeInTheDocument()
  })

  it('shows browser menu steps on other browsers and devices', () => {
    setNavigatorProperty('userAgent', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15')
    setNavigatorProperty('maxTouchPoints', 0)
    render(<InstallAppSection />)
    expect(screen.getByText('Open the browser menu.')).toBeInTheDocument()
    expect(screen.getByText('Choose Install app.')).toBeInTheDocument()
  })

  it('renders nothing when already running as an installed app', () => {
    const standaloneMatchMedia: typeof window.matchMedia = (query) => ({
      matches: query === '(display-mode: standalone)',
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => true,
    })
    window.matchMedia = standaloneMatchMedia
    expect(getInstallState()).toBe('installed')
    const { container } = render(<InstallAppSection />)
    expect(container).toBeEmptyDOMElement()
  })

  it('also treats iOS standalone mode as installed', () => {
    setNavigatorProperty('standalone', true)
    expect(getInstallState()).toBe('installed')
    const { container } = render(<InstallAppSection />)
    expect(container).toBeEmptyDOMElement()
  })
})

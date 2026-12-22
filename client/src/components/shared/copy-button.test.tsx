import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CopyButton } from '@/components/shared/copy-button'

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

function setClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
}

const liveText = (container: HTMLElement) => container.querySelector('[aria-live="polite"]')?.textContent ?? ''

describe('CopyButton', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard)
    else Reflect.deleteProperty(navigator, 'clipboard')
  })

  it('is a real button named Copy <value>, copies the text as shown to the clipboard', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    setClipboard(writeText)
    render(<CopyButton value="+91 98765 43210" variant="chip" />)

    const button = screen.getByRole('button', { name: 'Copy +91 98765 43210' })
    expect(button.tagName).toBe('BUTTON')
    expect(button).toHaveTextContent('+91 98765 43210')
    expect(button.querySelector('[data-icon="copy"]')).not.toBeNull()

    await act(async () => {
      fireEvent.click(button)
      await Promise.resolve()
    })

    expect(writeText).toHaveBeenCalledWith('+91 98765 43210')
  })

  it('shows a tick and Copied for 2 seconds on a chip, announces it and then returns to normal', async () => {
    setClipboard(vi.fn(() => Promise.resolve()))
    const { container } = render(<CopyButton value="careers@acme.example" variant="chip" />)
    const button = screen.getByRole('button', { name: 'Copy careers@acme.example' })

    await act(async () => {
      fireEvent.click(button)
      await Promise.resolve()
    })

    expect(button).toHaveTextContent('Copied')
    expect(button).toHaveAttribute('data-copied', 'true')
    expect(button.querySelector('[data-icon="check"]')?.closest('.invisible')).toBeNull()
    expect(liveText(container)).toBe('Copied')

    act(() => {
      vi.advanceTimersByTime(1999)
    })
    expect(button).toHaveTextContent('Copied')

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(button).toHaveTextContent('careers@acme.example')
    expect(button).toHaveAttribute('data-copied', 'false')
    expect(button.querySelector('[data-icon="copy"]')?.closest('.invisible')).toBeNull()
    expect(liveText(container)).toBe('')
  })

  it('on an inline button only changes its icon, keeps the value and announces Copied', async () => {
    setClipboard(vi.fn(() => Promise.resolve()))
    const { container } = render(<CopyButton value="hr@acme.example" variant="inline" />)
    const button = screen.getByRole('button', { name: 'Copy hr@acme.example' })

    await act(async () => {
      fireEvent.click(button)
      await Promise.resolve()
    })

    expect(button).toHaveTextContent('hr@acme.example')
    expect(button).not.toHaveTextContent('Copied')
    expect(button).toHaveAttribute('data-copied', 'true')
    expect(button.querySelector('[data-icon="check"]')).not.toBeNull()
    expect(liveText(container)).toBe('Copied')
  })

  it('copies when activated with the keyboard', async () => {
    vi.useRealTimers()
    const user = userEvent.setup()
    const writeText = vi.fn(() => Promise.resolve())
    setClipboard(writeText)
    render(<CopyButton value="hr@acme.example" variant="inline" />)

    const button = screen.getByRole('button', { name: 'Copy hr@acme.example' })
    await user.tab()
    expect(button).toHaveFocus()
    await user.keyboard('{Enter}')
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('hr@acme.example'))
    await user.keyboard(' ')
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(2))
  })

  it('says so in a toast when the clipboard is refused and shows no copied state', async () => {
    const toastError = vi.spyOn(toast, 'error').mockImplementation(() => '')
    setClipboard(vi.fn(() => Promise.reject(new Error('denied'))))
    const { container } = render(<CopyButton value="hr@acme.example" variant="chip" />)
    const button = screen.getByRole('button', { name: 'Copy hr@acme.example' })

    await act(async () => {
      fireEvent.click(button)
      await Promise.resolve()
    })

    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/Couldn't copy/))
    expect(button).toHaveTextContent('hr@acme.example')
    expect(button).toHaveAttribute('data-copied', 'false')
    expect(button.querySelector('[data-icon="check"]')?.closest('.invisible')).not.toBeNull()
    expect(liveText(container)).toBe('')
  })
})

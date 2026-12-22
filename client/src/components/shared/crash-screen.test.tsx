import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { CrashScreen } from '@/components/shared/crash-screen'

function renderScreen(variant: 'page' | 'app' | 'load', onRetry = vi.fn()) {
  render(
    <MemoryRouter>
      <CrashScreen variant={variant} onRetry={onRetry} />
    </MemoryRouter>,
  )
  return onRetry
}

describe('CrashScreen, page variant', () => {
  it('has a heading that takes focus, and says what to do', () => {
    renderScreen('page')

    const heading = screen.getByRole('heading', { level: 1, name: 'This page stopped working' })
    expect(heading).toHaveFocus()
    expect(screen.getByText(/trying again often fixes it/i)).toBeInTheDocument()
  })

  it('offers Try again and a link to the tracker, and brings no landmark of its own', async () => {
    const onRetry = renderScreen('page')

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('link', { name: 'Go to tracker' })).toHaveAttribute('href', '/')
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
  })
})

describe('CrashScreen, load variant', () => {
  it('says the page could not be loaded, gives the likely causes, and takes focus', () => {
    renderScreen('load')

    const heading = screen.getByRole('heading', { level: 1, name: "This page couldn't load" })
    expect(heading).toHaveFocus()
    expect(screen.getByText(/offline, or JobVault may have been updated/i)).toBeInTheDocument()
  })

  it('offers only a reload (another page would not load either), and brings no landmark of its own', async () => {
    const onRetry = renderScreen('load')

    await userEvent.click(screen.getByRole('button', { name: 'Reload the page' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.queryByRole('main')).not.toBeInTheDocument()
  })
})

describe('CrashScreen, app variant', () => {
  it('is a full page with its own main landmark and a focused heading', () => {
    renderScreen('app')

    expect(screen.getByRole('main')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'JobVault stopped working' })).toHaveFocus()
  })

  it('asks for a reload through onRetry', async () => {
    const onRetry = renderScreen('app')

    await userEvent.click(screen.getByRole('button', { name: 'Reload the page' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})

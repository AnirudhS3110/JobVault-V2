import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { SiteFilter, type SiteOption } from '@/components/shared/site-filter'
import type { JobSite } from '@/lib/job-sites'

function Harness({ options, initial = [], onChange }: { options: readonly SiteOption[]; initial?: JobSite[]; onChange?: (next: JobSite[]) => void }) {
  const [selected, setSelected] = useState<JobSite[]>(initial)
  return (
    <SiteFilter
      options={options}
      selected={selected}
      onChange={(next) => {
        setSelected(next)
        onChange?.(next)
      }}
    />
  )
}

const OPTIONS: readonly SiteOption[] = [
  { value: 'OTHER', count: 1 },
  { value: 'NAUKRI', count: 2 },
  { value: 'LINKEDIN', count: 3 },
]

describe('SiteFilter', () => {
  it('renders nothing when there are no options', () => {
    const { container } = render(<SiteFilter options={[]} selected={[]} onChange={() => undefined} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows All first, the given options with counts in order, Others last, and All pressed when nothing is chosen', () => {
    render(<SiteFilter options={OPTIONS} selected={[]} onChange={() => undefined} />)
    const group = screen.getByRole('group', { name: 'Website' })
    const buttons = within(group).getAllByRole('button')
    expect(buttons.map((button) => button.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'All',
      'LinkedIn (3)',
      'Naukri (2)',
      'Others (1)',
    ])
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true')
    expect(buttons[1]).toHaveAttribute('aria-pressed', 'false')
    expect(buttons[3]).toHaveAttribute('aria-pressed', 'false')
  })

  it('lets several websites be chosen at once and All clear the choice', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Harness options={OPTIONS} onChange={onChange} />)
    const group = screen.getByRole('group', { name: 'Website' })
    const linkedin = within(group).getByRole('button', { name: 'LinkedIn (3)' })
    const naukri = within(group).getByRole('button', { name: 'Naukri (2)' })
    const all = within(group).getByRole('button', { name: 'All' })

    await user.click(linkedin)
    expect(linkedin).toHaveAttribute('aria-pressed', 'true')
    expect(all).toHaveAttribute('aria-pressed', 'false')
    await user.click(naukri)
    expect(linkedin).toHaveAttribute('aria-pressed', 'true')
    expect(naukri).toHaveAttribute('aria-pressed', 'true')
    expect(onChange).toHaveBeenLastCalledWith(['LINKEDIN', 'NAUKRI'])

    await user.click(linkedin)
    expect(linkedin).toHaveAttribute('aria-pressed', 'false')
    expect(naukri).toHaveAttribute('aria-pressed', 'true')

    await user.click(all)
    expect(all).toHaveAttribute('aria-pressed', 'true')
    expect(naukri).toHaveAttribute('aria-pressed', 'false')
    expect(onChange).toHaveBeenLastCalledWith([])
  })

  it('shows the chosen state with an icon as well as colour, and works by keyboard', async () => {
    const user = userEvent.setup()
    render(<Harness options={OPTIONS} />)
    const linkedin = screen.getByRole('button', { name: 'LinkedIn (3)' })
    expect(linkedin.querySelector('svg')).toBeNull()

    linkedin.focus()
    await user.keyboard('{Enter}')
    expect(linkedin).toHaveAttribute('aria-pressed', 'true')
    expect(linkedin.querySelector('svg')).not.toBeNull()

    await user.tab()
    expect(screen.getByRole('button', { name: 'Naukri (2)' })).toHaveFocus()
    await user.keyboard(' ')
    expect(screen.getByRole('button', { name: 'Naukri (2)' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('wraps cleanly and lets long rows shrink instead of overflowing the page', () => {
    render(<SiteFilter options={OPTIONS} selected={[]} onChange={() => undefined} />)
    const group = screen.getByRole('group', { name: 'Website' })
    const row = group.querySelector('.flex-wrap')
    expect(row).not.toBeNull()
    expect(group.className).toContain('min-w-0')
    expect(group.className).toContain('max-w-full')
  })
})

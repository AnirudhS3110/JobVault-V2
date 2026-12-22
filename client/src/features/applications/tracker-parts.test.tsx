import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { TrackedApplication } from '@/features/applications/application-schemas'
import { COLUMN_LABELS } from '@/features/applications/applications-copy'
import { TrackerCards } from '@/features/applications/tracker-cards'
import { TrackerStageBar, type StageTotals } from '@/features/applications/tracker-stage-bar'
import { TrackerTable } from '@/features/applications/tracker-table'
import { TrackerToolbar } from '@/features/applications/tracker-toolbar'
import { SORT_KEYS } from '@/features/applications/tracker-rows'
import type { TrackerSelection } from '@/features/applications/use-tracker-selection'
import { makeJob } from '@/test/jobs-handlers'

const totals: StageTotals = { SAVED: 1, APPLIED: 0, ASSESSMENT: null, INTERVIEW: 3, OFFER: 0, REJECTED: 0, WITHDRAWN: 0 }

describe('TrackerStageBar', () => {
  it('has a toggle per status in pipeline order, named with its count, and a dash for none', () => {
    render(<TrackerStageBar totals={totals} active="INTERVIEW" onChange={() => undefined} />)

    const names = within(screen.getByRole('group', { name: 'Filter by status' }))
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'))
    expect(names).toEqual([
      'Saved: 1 job',
      'Applied: 0 jobs',
      "Assessment: couldn't load",
      'Interview: 3 jobs',
      'Offer: 0 jobs',
      'Rejected: 0 jobs',
      'Withdrawn: 0 jobs',
    ])
    expect(screen.getByRole('button', { name: 'Interview: 3 jobs' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Saved: 1 job' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'Applied: 0 jobs' })).toHaveTextContent('–')
    expect(screen.getByRole('button', { name: "Assessment: couldn't load" })).toHaveTextContent('?')
  })

  it('narrows to a status when it is chosen and shows everything when the chosen one is pressed again', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const { rerender } = render(<TrackerStageBar totals={totals} active={null} onChange={onChange} />)

    await user.click(screen.getByRole('button', { name: 'Saved: 1 job' }))
    expect(onChange).toHaveBeenLastCalledWith('SAVED')

    rerender(<TrackerStageBar totals={totals} active="SAVED" onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: 'Saved: 1 job' }))
    expect(onChange).toHaveBeenLastCalledWith(null)
  })
})

describe('TrackerToolbar', () => {
  const baseProps = {
    query: '',
    onQueryChange: () => undefined,
    selectedCount: 0,
    allSelected: false,
    someSelected: false,
    onSelectAll: () => undefined,
    onMoveSelected: () => undefined,
    onRemoveSelected: () => undefined,
    busy: false,
  }
  const renderToolbar = (props: Partial<typeof baseProps> = {}) =>
    render(
      <MemoryRouter>
        <TrackerToolbar {...baseProps} {...props} />
      </MemoryRouter>,
    )

  it('has search, the master checkbox with its count and a way to add a job, but no Manage selected until something is ticked', () => {
    renderToolbar()

    expect(screen.getByRole('searchbox', { name: 'Search your jobs' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Select all jobs' })).not.toBeChecked()
    expect(screen.getByText('0 selected')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add job' })).toHaveAttribute('href', '/jobs/new')
    expect(screen.queryByRole('button', { name: /Manage selected/ })).not.toBeInTheDocument()
  })

  it('shows the master checkbox as mixed when only some rows are ticked', () => {
    renderToolbar({ selectedCount: 1, someSelected: true })
    expect(screen.getByRole('checkbox', { name: 'Select all jobs' })).toHaveAttribute('aria-checked', 'mixed')
  })

  it('reports the search text and the master checkbox', async () => {
    const user = userEvent.setup()
    const onQueryChange = vi.fn()
    const onSelectAll = vi.fn()
    renderToolbar({ onQueryChange, onSelectAll })

    await user.type(screen.getByRole('searchbox', { name: 'Search your jobs' }), 'a')
    await user.click(screen.getByRole('checkbox', { name: 'Select all jobs' }))

    expect(onQueryChange).toHaveBeenCalledWith('a')
    expect(onSelectAll).toHaveBeenCalledWith(true)
  })

  it('changes the status of the selection from the Status submenu, and offers all seven statuses', async () => {
    const user = userEvent.setup()
    const onMoveSelected = vi.fn()
    renderToolbar({ selectedCount: 2, someSelected: true, onMoveSelected })

    await user.click(screen.getByRole('button', { name: /Manage selected/ }))
    // By keyboard, the way a screen-reader user does: down to Status, right to open it (the first status has focus).
    await screen.findByRole('menuitem', { name: 'Status' })
    await user.keyboard('{ArrowDown}{ArrowRight}')
    const options = await screen.findAllByRole('menuitem')
    expect(options.map((option) => option.textContent).slice(1, 8)).toEqual(['Saved', 'Applied', 'Assessment', 'Interview', 'Offer', 'Rejected', 'Withdrawn'])
    // Four steps down from Saved is Offer.
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{Enter}')

    expect(onMoveSelected.mock.calls).toEqual([['OFFER']])
  })

  it('asks to remove the selection, giving the menu button back for focus', async () => {
    const user = userEvent.setup()
    const onRemoveSelected = vi.fn()
    renderToolbar({ selectedCount: 2, someSelected: true, onRemoveSelected })

    await user.click(screen.getByRole('button', { name: /Manage selected/ }))
    await user.click(await screen.findByRole('menuitem', { name: 'Remove from tracker' }))

    expect(onRemoveSelected).toHaveBeenCalledTimes(1)
    expect(onRemoveSelected.mock.calls[0]?.[0]).toBeInstanceOf(HTMLElement)
  })
})

function application(id: string, overrides: Partial<TrackedApplication> = {}, job: Parameters<typeof makeJob>[0] | null = {}): TrackedApplication {
  return {
    id,
    jobId: `job-${id}`,
    status: 'APPLIED',
    savedAt: '2026-12-01T00:00:00.000Z',
    appliedAt: '2026-12-03T00:00:00.000Z',
    statusUpdatedAt: '2026-12-03T00:00:00.000Z',
    notes: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-03T00:00:00.000Z',
    availability: job ? { state: 'AVAILABLE', reason: null } : { state: 'HIDDEN_BY_POSTER', reason: null },
    job: job ? makeJob({ id: `job-${id}`, ...job }) : null,
    ...overrides,
  }
}

function selectionOf(selected: string[] = [], toggle: (id: string) => void = () => undefined): TrackerSelection {
  return {
    selectedIds: new Set(selected),
    count: selected.length,
    allSelected: false,
    someSelected: selected.length > 0,
    isSelected: (id) => selected.includes(id),
    toggle,
    setAll: () => undefined,
    clear: () => undefined,
  }
}

describe('TrackerTable', () => {
  const renderTable = (rows: TrackedApplication[], extra: Partial<Parameters<typeof TrackerTable>[0]> = {}) =>
    render(
      <MemoryRouter>
        <TrackerTable
          rows={rows}
          sort={null}
          onSortChange={() => undefined}
          selection={selectionOf()}
          movingIds={new Set()}
          landedId={null}
          onMove={() => undefined}
          onRemove={() => undefined}
          {...extra}
        />
      </MemoryRouter>,
    )

  it('has a column for each fact we hold about a job, and no more', () => {
    renderTable([application('a')])

    const headers = screen.getAllByRole('columnheader').map((header) => header.textContent?.trim())
    expect(headers).toEqual(['Select', 'Job position', 'Company', 'Salary', 'Location', 'Status', 'Date saved', 'Deadline', 'Date applied', 'Actions'])
  })

  it('shows one job per row, with its title as a link that opens the record', () => {
    renderTable([application('a', {}, { title: 'Backend Engineer', company: 'Acme', salary: '$120k', location: 'Remote', closingDate: '2026-12-31T00:00:00.000Z' })])

    const row = screen.getByRole('row', { name: /Backend Engineer/ })
    expect(within(row).getByRole('link', { name: 'Backend Engineer' })).toHaveAttribute('href', expect.stringContaining('?application=a'))
    for (const text of ['Acme', '$120k', 'Remote', 'Applied', '1 Dec 2026', '31 Dec 2026', '3 Dec 2026']) {
      expect(within(row).getByText(text)).toBeInTheDocument()
    }
  })

  it('shows a dash for what a job does not have', () => {
    renderTable([application('a', { appliedAt: null }, { salary: null, location: null, closingDate: null })])

    const row = screen.getByRole('row', { name: /Backend Engineer/ })
    expect(within(row).getAllByText('—')).toHaveLength(4)
  })

  it('says what the poster did instead of showing a job it cannot, and shows dashes for the job columns', () => {
    renderTable([application('a', {}, null)])

    const row = screen.getAllByRole('row')[1]!
    expect(within(row).getByText('This job is no longer shared with you')).toBeInTheDocument()
    expect(within(row).getAllByText('—').length).toBeGreaterThanOrEqual(4)
  })

  it('shows text from people as text, never as markup', () => {
    renderTable([application('a', {}, { title: '<img src=x onerror=alert(1)>Dev', company: '<b>Evil</b>' })])

    expect(screen.getByText('<img src=x onerror=alert(1)>Dev')).toBeInTheDocument()
    expect(screen.getByText('<b>Evil</b>')).toBeInTheDocument()
    expect(document.querySelector('table img, table b, table script')).toBeNull()
  })

  it('marks the sorted column and sorts when a header is pressed', async () => {
    const user = userEvent.setup()
    const onSortChange = vi.fn()
    renderTable([application('a')], { sort: { key: 'company', direction: 'desc' }, onSortChange })

    expect(screen.getByRole('columnheader', { name: 'Company' })).toHaveAttribute('aria-sort', 'descending')
    expect(screen.getByRole('columnheader', { name: 'Salary' })).not.toHaveAttribute('aria-sort')

    await user.click(screen.getByRole('button', { name: 'Salary' }))
    expect(onSortChange).toHaveBeenLastCalledWith({ key: 'salary', direction: 'asc' })
    await user.click(screen.getByRole('button', { name: 'Company' }))
    expect(onSortChange).toHaveBeenLastCalledWith(null)
  })

  it('ticks a row, and shows the ticked ones as checked', async () => {
    const user = userEvent.setup()
    const toggle = vi.fn()
    renderTable([application('a', {}, { title: 'First' }), application('b', {}, { title: 'Second' })], { selection: selectionOf(['b'], toggle) })

    expect(screen.getByRole('checkbox', { name: 'Select First' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Select Second' })).toBeChecked()

    await user.click(screen.getByRole('checkbox', { name: 'Select First' }))
    expect(toggle).toHaveBeenCalledWith('a')
  })

  it('changes one row from its menu, and cannot touch a row whose move is in flight', async () => {
    const user = userEvent.setup()
    const onMove = vi.fn()
    const rows = [application('a', {}, { title: 'First' }), application('b', {}, { title: 'Second' })]
    renderTable(rows, { onMove, movingIds: new Set(['b']) })

    expect(screen.getByRole('button', { name: 'Change status of Second' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Select Second' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Change status of First' }))
    await user.click(await screen.findByRole('menuitemradio', { name: 'Offer' }))
    expect(onMove).toHaveBeenCalledWith(rows[0], 'OFFER')
  })

  it('has a scrolling region that the keyboard can reach', () => {
    renderTable([application('a')])
    expect(screen.getByRole('region', { name: 'Tracked jobs' })).toHaveAttribute('tabindex', '0')
  })
})

describe('TrackerCards', () => {
  const renderCards = (rows: TrackedApplication[], extra: Partial<Parameters<typeof TrackerCards>[0]> = {}) =>
    render(
      <MemoryRouter>
        <TrackerCards
          rows={rows}
          sort={null}
          onSortChange={() => undefined}
          selection={selectionOf()}
          movingIds={new Set()}
          landedId={null}
          onMove={() => undefined}
          onRemove={() => undefined}
          {...extra}
        />
      </MemoryRouter>,
    )

  it('shows a card per job with its facts and only the dates that exist', () => {
    renderCards([
      application('a', { appliedAt: null }, { title: 'Backend Engineer', company: 'Acme', salary: '$120k', location: 'Remote', closingDate: null }),
    ])

    const card = document.querySelector('[data-application="a"]') as HTMLElement
    expect(card.tagName).toBe('LI')
    expect(within(card).getByRole('checkbox', { name: 'Select Backend Engineer' })).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'Backend Engineer' })).toHaveAttribute('href', expect.stringContaining('?application=a'))
    expect(within(card).getByRole('button', { name: 'Change status of Backend Engineer' })).toBeInTheDocument()
    for (const text of ['Acme', 'Remote', '$120k', 'Applied', 'Date saved', '1 Dec 2026']) {
      expect(within(card).getByText(text)).toBeInTheDocument()
    }
    expect(within(card).queryByText('Deadline')).not.toBeInTheDocument()
    expect(within(card).queryByText('Date applied')).not.toBeInTheDocument()
    expect(within(card).queryByText('3 Dec 2026')).not.toBeInTheDocument()
  })

  it('shows closing and applied dates when present, and keeps the row state attributes', () => {
    renderCards([application('a', {}, { title: 'Backend Engineer', closingDate: '2026-12-31T00:00:00.000Z' })], {
      movingIds: new Set(['a']),
      landedId: 'a',
    })

    const card = document.querySelector('[data-application="a"]') as HTMLElement
    expect(card).toHaveAttribute('data-landed', 'true')
    expect(card).toHaveAttribute('aria-busy', 'true')
    expect(within(card).getByText('Deadline')).toBeInTheDocument()
    expect(within(card).getByText('31 Dec 2026')).toBeInTheDocument()
    expect(within(card).getByText('Date applied')).toBeInTheDocument()
    expect(within(card).getByText('3 Dec 2026')).toBeInTheDocument()
    expect(within(card).getByRole('checkbox', { name: 'Select Backend Engineer' })).toBeDisabled()
    expect(within(card).getByRole('button', { name: 'Change status of Backend Engineer' })).toBeDisabled()
  })

  it('offers Default order and both directions for every sortable column', async () => {
    const user = userEvent.setup()
    const onSortChange = vi.fn()
    renderCards([application('a')], { onSortChange })

    const select = screen.getByRole('combobox', { name: 'Sort by' })
    expect(select).toHaveValue('')
    const options = within(select).getAllByRole('option')
    expect(options).toHaveLength(1 + SORT_KEYS.length * 2)
    expect(options[0]).toHaveTextContent('Default order')
    for (const key of SORT_KEYS) {
      expect(options.some((option) => option.textContent?.includes(`${COLUMN_LABELS[key]} (`))).toBe(true)
    }

    await user.selectOptions(select, 'company:desc')
    expect(onSortChange).toHaveBeenLastCalledWith({ key: 'company', direction: 'desc' })
    await user.selectOptions(select, '')
    expect(onSortChange).toHaveBeenLastCalledWith(null)
  })
})

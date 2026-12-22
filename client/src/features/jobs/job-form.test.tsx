import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { JobForm } from '@/features/jobs/job-form'
import type { JobFormValues } from '@/features/jobs/job-form-schema'
import { emptyJobFormValues, toFormValues } from '@/features/jobs/job-form-values'
import { JOB_LIMITS } from '@/features/jobs/job-limits'
import { ApiError } from '@/services/api-error'
import { makeJob } from '@/test/jobs-handlers'

const existing = toFormValues(makeJob({ description: 'Build APIs', visibility: 'PUBLIC', closingDate: '2099-01-31T00:00:00.000Z' }))

function renderForm(props: Partial<React.ComponentProps<typeof JobForm>> = {}) {
  const onSubmit = vi.fn<(values: JobFormValues) => Promise<unknown>>(() => Promise.resolve())
  render(<JobForm initialValues={existing} submitLabel="Save changes" submittingLabel="Saving…" onSubmit={onSubmit} requireChanges {...props} />)
  return { onSubmit }
}

const validationError = (details: unknown) =>
  new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: 'Request validation failed', details })

describe('JobForm', () => {
  it('shows the job in its fields', () => {
    renderForm()
    expect(screen.getByLabelText(/Job title/)).toHaveValue('Backend Engineer')
    expect(screen.getByLabelText(/^Company/)).toHaveValue('Acme')
    expect(screen.getByLabelText(/Original posting/)).toHaveValue('https://example.com/jobs/1')
    expect(screen.getByLabelText('Closing date')).toHaveValue('2099-01-31')
    expect(screen.getByLabelText('Description')).toHaveValue('Build APIs')
    expect(screen.getByRole('list', { name: 'Added skills' })).toHaveTextContent('Node.jsMongoDB')
    expect(screen.getByRole('radio', { name: /Public/ })).toBeChecked()
  })

  it('shows Department at Not stated and sends a chosen department or an empty one', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm()
    const department = screen.getByLabelText('Department')
    expect(department).toHaveValue('')
    expect(within(department).getByRole('option', { name: 'Not stated' })).toBeInTheDocument()

    await user.selectOptions(department, 'DESIGN')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit.mock.calls[0]?.[0].department).toBe('DESIGN')
  })

  it('clears a department back to Not stated', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn<(values: JobFormValues) => Promise<unknown>>(() => Promise.resolve())
    render(
      <JobForm
        initialValues={{ ...existing, department: 'DESIGN' }}
        submitLabel="Save changes"
        submittingLabel="Saving…"
        onSubmit={onSubmit}
        requireChanges
      />,
    )
    const department = screen.getByLabelText('Department')
    expect(department).toHaveValue('DESIGN')

    await user.selectOptions(department, '')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit.mock.calls[0]?.[0].department).toBe('')
  })

  it('keeps the save button disabled until something changes', async () => {
    const user = userEvent.setup()
    renderForm()
    const save = screen.getByRole('button', { name: 'Save changes' })
    expect(save).toBeDisabled()

    await user.type(screen.getByLabelText(/Job title/), '!')
    expect(save).toBeEnabled()
  })

  it('sends the checked, trimmed values', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm()
    const title = screen.getByLabelText(/Job title/)
    await user.clear(title)
    await user.type(title, '  Staff Engineer  ')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ title: 'Staff Engineer', company: 'Acme', visibility: 'PUBLIC' })
  })

  it('refuses an empty required field and says which', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm()
    await user.clear(screen.getByLabelText(/Job title/))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Job title is required')).toBeInTheDocument()
    expect(screen.getByLabelText(/Job title/)).toBeInvalid()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('refuses an address that is not http or https', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm()
    const link = screen.getByLabelText(/Apply link/)
    await user.clear(link)
    await user.type(link, 'javascript:alert(1)')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText(/starts with http:\/\/ or https:\/\//, { selector: 'p' })).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('counts the description and refuses more than 20000 characters', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm()
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'x'.repeat(JOB_LIMITS.description + 1) } })

    expect(await screen.findByText(`${JOB_LIMITS.description + 1} / ${JOB_LIMITS.description}`)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText(`Description must be at most ${JOB_LIMITS.description} characters`)).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('adds a skill and sends the new list', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm()
    await user.type(screen.getByLabelText('Skills'), 'Redis{Enter}')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0]?.[0].skills).toEqual(['Node.js', 'MongoDB', 'Redis'])
    expect(screen.getByText('3 / 30')).toBeInTheDocument()
  })

  it('clears the closing date with its button', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm()
    await user.click(screen.getByRole('button', { name: 'Clear date' }))
    expect(screen.getByLabelText('Closing date')).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Clear date' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0]?.[0].closingDate).toBe('')
  })

  it('makes a new job choose who can see it', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn(() => Promise.resolve())
    render(
      <JobForm
        initialValues={{ ...emptyJobFormValues(), title: 'A', company: 'B', sourceUrl: 'https://example.com' }}
        submitLabel="Add job"
        submittingLabel="Adding…"
        onSubmit={onSubmit}
      />,
    )
    expect(screen.getByRole('radio', { name: /Public/ })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: /Private/ })).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Add job' }))

    expect(await screen.findByText('Choose who can see this job.')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Add job' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
  })

  describe('server answers', () => {
    it('shows a field message next to its field, and a skills.N message at the skills', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn(() =>
        Promise.reject(validationError([{ path: 'title', message: 'Server says no' }, { path: 'skills.1', message: 'Skill is wrong' }])),
      )
      renderForm({ onSubmit })
      await user.type(screen.getByLabelText(/Job title/), '!')
      await user.click(screen.getByRole('button', { name: 'Save changes' }))

      expect(await screen.findByText('Server says no')).toBeInTheDocument()
      expect(screen.getByLabelText(/Job title/)).toBeInvalid()
      expect(screen.getByText('Skill is wrong')).toBeInTheDocument()
    })

    it('shows a message that names no field as one alert, and keeps what was typed', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn(() => Promise.reject(validationError([{ path: '', message: 'At least one field is required' }])))
      renderForm({ onSubmit })
      await user.type(screen.getByLabelText(/Job title/), '!')
      await user.click(screen.getByRole('button', { name: 'Save changes' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('At least one field is required')
      expect(screen.getByLabelText(/Job title/)).toHaveValue('Backend Engineer!')
    })

    it('shows nothing of its own for any other failure, and keeps what was typed', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn(() => Promise.reject(new ApiError({ status: 500, code: 'INTERNAL_SERVER_ERROR', message: 'Boom' })))
      renderForm({ onSubmit })
      await user.type(screen.getByLabelText(/Job title/), '!')
      await user.click(screen.getByRole('button', { name: 'Save changes' }))

      await waitFor(() => expect(onSubmit).toHaveBeenCalled())
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(screen.getByLabelText(/Job title/)).toHaveValue('Backend Engineer!')
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
    })
  })

  describe('confirmBeforeSubmit', () => {
    it('does not save when the answer is no', async () => {
      const user = userEvent.setup()
      const confirmBeforeSubmit = vi.fn(() => Promise.resolve(false))
      const { onSubmit } = renderForm({ confirmBeforeSubmit })
      await user.click(screen.getByRole('radio', { name: /Private/ }))
      await user.click(screen.getByRole('button', { name: 'Save changes' }))

      await waitFor(() => expect(confirmBeforeSubmit).toHaveBeenCalled())
      expect(onSubmit).not.toHaveBeenCalled()
    })

    it('saves when the answer is yes, and is not asked when the values are invalid', async () => {
      const user = userEvent.setup()
      const confirmBeforeSubmit = vi.fn(() => Promise.resolve(true))
      const { onSubmit } = renderForm({ confirmBeforeSubmit })
      await user.clear(screen.getByLabelText(/Job title/))
      await user.click(screen.getByRole('button', { name: 'Save changes' }))
      await screen.findByText('Job title is required')
      expect(confirmBeforeSubmit).not.toHaveBeenCalled()

      await user.type(screen.getByLabelText(/Job title/), 'Back')
      await user.click(screen.getByRole('button', { name: 'Save changes' }))
      await waitFor(() => expect(onSubmit).toHaveBeenCalled())
      expect(confirmBeforeSubmit).toHaveBeenCalledTimes(1)
    })
  })

  it('tells the page when there are unsaved edits, and when there are none again', async () => {
    const user = userEvent.setup()
    const onDirtyChange = vi.fn()
    renderForm({ onDirtyChange })
    expect(onDirtyChange).toHaveBeenLastCalledWith(false)

    await user.type(screen.getByLabelText(/Job title/), '!')
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(true))
    await user.type(screen.getByLabelText(/Job title/), '{Backspace}')
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false))
  })

  it('shows every string as text', () => {
    render(
      <JobForm
        initialValues={{ ...existing, title: '<img src=x onerror=alert(1)>', skills: ['<b>bold</b>'] }}
        submitLabel="Save"
        submittingLabel="Saving…"
        onSubmit={() => Promise.resolve()}
      />,
    )
    expect(screen.getByLabelText(/Job title/)).toHaveValue('<img src=x onerror=alert(1)>')
    expect(screen.getByText('<b>bold</b>')).toBeInTheDocument()
    expect(document.querySelector('img, b')).toBeNull()
  })
})

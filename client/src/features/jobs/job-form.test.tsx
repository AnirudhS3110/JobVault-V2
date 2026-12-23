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

  it('shows a sourceUrl help override and the audience notice, limiting visibility when privateOnly', () => {
    render(
      <JobForm
        initialValues={{ ...emptyJobFormValues(), title: 'A', company: 'B', sourceUrl: '', visibility: 'PRIVATE' }}
        submitLabel="Add job"
        submittingLabel="Adding…"
        onSubmit={() => Promise.resolve()}
        privateOnly
        visibilityNotice="This post is not public on LinkedIn, so only you can keep it."
        sourceUrlHelp="LinkedIn showed no link for this post. Paste one."
      />,
    )
    expect(screen.getByText('LinkedIn showed no link for this post. Paste one.')).toBeInTheDocument()
    expect(screen.getByText('This post is not public on LinkedIn, so only you can keep it.')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Private/ })).toBeChecked()
    expect(screen.queryByRole('radio', { name: /Public/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /Community/ })).not.toBeInTheDocument()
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

  describe('HR contacts', () => {
    const withContacts = toFormValues(
      makeJob({ contactEmails: ['careers@acme.example'], contactPhones: ['+91 98765 43210'] }),
    )

    it('shows the saved HR emails and phone numbers with the help text', () => {
      renderForm({ initialValues: withContacts })
      expect(screen.getByRole('list', { name: 'Added HR emails' })).toHaveTextContent('careers@acme.example')
      expect(screen.getByRole('list', { name: 'Added HR phone numbers' })).toHaveTextContent('+91 98765 43210')
      expect(screen.getAllByText('Everyone who can see this job will see these. Leave them out if HR did not share them for applicants.')).toHaveLength(2)
    })

    it('adds an email and a phone with spaces in it without ending the phone at a space, and sends both', async () => {
      const user = userEvent.setup()
      const { onSubmit } = renderForm({
        initialValues: toFormValues(makeJob({ contactEmails: [], contactPhones: [] })),
      })

      await user.type(screen.getByLabelText('HR emails'), 'HR@Acme.Example{Enter}')
      const phone = screen.getByLabelText('HR phone numbers')
      await user.type(phone, '+1 (415) 555-2671')
      expect(screen.queryByRole('list', { name: 'Added HR phone numbers' })).not.toBeInTheDocument()
      await user.type(phone, '{Enter}')
      expect(screen.getByRole('list', { name: 'Added HR phone numbers' })).toHaveTextContent('+1 (415) 555-2671')

      await user.click(screen.getByRole('button', { name: 'Save changes' }))
      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
      expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
        contactEmails: ['hr@acme.example'],
        contactPhones: ['+1 (415) 555-2671'],
      })
    })

    it('refuses a phone already in the list written with other separators', async () => {
      const user = userEvent.setup()
      renderForm({ initialValues: withContacts })
      const phone = screen.getByLabelText('HR phone numbers')
      await user.type(phone, '919876543210{Enter}')

      expect(screen.getByText('That phone number is already in the list.')).toBeInTheDocument()
      expect(screen.getByRole('list', { name: 'Added HR phone numbers' })).toHaveTextContent('+91 98765 43210')
      expect(phone).toHaveValue('919876543210')
      expect(phone).toBeInvalid()
    })

    it('shows messages for an invalid email and phone number and sends nothing', async () => {
      const user = userEvent.setup()
      const { onSubmit } = renderForm({
        initialValues: toFormValues(makeJob({ contactEmails: [], contactPhones: [] })),
      })
      await user.type(screen.getByLabelText('HR emails'), 'not-an-email{Enter}')
      await user.type(screen.getByLabelText('HR phone numbers'), '12345{Enter}')
      await user.click(screen.getByRole('button', { name: 'Save changes' }))

      expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument()
      expect(
        await screen.findByText('Enter a phone number with 7 to 15 digits, using only spaces, +, (, ), -, or . (with + first).'),
      ).toBeInTheDocument()
      expect(screen.getByLabelText('HR emails')).toBeInvalid()
      expect(screen.getByLabelText('HR phone numbers')).toBeInvalid()
      expect(onSubmit).not.toHaveBeenCalled()
    })

    it('removes contacts with their remove buttons, so they can be emptied', async () => {
      const user = userEvent.setup()
      const { onSubmit } = renderForm({ initialValues: withContacts })
      await user.click(screen.getByRole('button', { name: 'Remove careers@acme.example' }))
      await user.click(screen.getByRole('button', { name: 'Remove +91 98765 43210' }))
      await user.click(screen.getByRole('button', { name: 'Save changes' }))

      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
      expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ contactEmails: [], contactPhones: [] })
    })

    it('shows server messages for the HR contact fields next to them', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn(() =>
        Promise.reject(
          validationError([
            { path: 'contactEmails', message: 'Server says emails no' },
            { path: 'contactPhones.0', message: 'Server says phone no' },
          ]),
        ),
      )
      renderForm({ initialValues: withContacts, onSubmit })
      await user.type(screen.getByLabelText('HR emails'), 'hr@acme.example{Enter}')
      await user.click(screen.getByRole('button', { name: 'Save changes' }))

      expect(await screen.findByText('Server says emails no')).toBeInTheDocument()
      expect(screen.getByText('Server says phone no')).toBeInTheDocument()
      expect(screen.getByLabelText('HR emails')).toBeInvalid()
      expect(screen.getByLabelText('HR phone numbers')).toBeInvalid()
    })
  })
})

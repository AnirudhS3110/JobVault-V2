import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import type { JobPreferences } from '@/features/job-preferences/job-preferences-api'
import {
  CANCEL,
  EDIT,
  FIELD_LABELS,
  JOB_TYPE_LABELS,
  LOAD_FAILED,
  LOCATIONS_LIST_LABEL,
  NO_ROLE_OR_SKILL,
  REMOVE,
  REMOVED,
  REMOVE_FAILED,
  ROLES_LIST_LABEL,
  SAVE,
  SAVED,
  SECTION_TITLE,
  TRY_AGAIN,
  YEARS_INVALID,
} from '@/features/job-preferences/job-preferences-copy'
import { LOAD_WAIT } from '@/test/add-job-helpers'
import { meSignedIn } from '@/test/auth-handlers'
import { expectNoAxeViolations } from '@/test/axe'
import { fakeJobPreferencesServer, makeJobPreferences } from '@/test/job-preferences-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

// Rendering the whole profile and filling several fields in jsdom can take a few seconds on a busy machine.
vi.setConfig({ testTimeout: 20_000 })

const SLOW = 20_000

async function openProfile(initial: JobPreferences | null) {
  const fake = fakeJobPreferencesServer(initial)
  server.use(meSignedIn(), ...fake.handlers)
  const view = renderApp('/profile')
  const section = await screen.findByRole('region', { name: SECTION_TITLE }, LOAD_WAIT)
  if (initial) {
    await within(section).findByRole('button', { name: EDIT }, LOAD_WAIT)
  } else {
    await within(section).findByLabelText(FIELD_LABELS.roles, undefined, LOAD_WAIT)
  }
  return { fake, section, ...view }
}

describe('Job preferences on the profile page', () => {
  it('sends exactly the documented body on the first save', async () => {
    const { fake, section } = await openProfile(null)
    const user = userEvent.setup()

    await user.type(within(section).getByLabelText(FIELD_LABELS.roles), 'Backend developer{Enter}')
    await user.type(within(section).getByLabelText(FIELD_LABELS.skills), 'Node.js{Enter}MongoDB{Enter}')
    await user.type(within(section).getByLabelText(FIELD_LABELS.experienceYears), '0.5')
    await user.type(within(section).getByLabelText(FIELD_LABELS.summary), 'Final-year B.Tech student.')
    await user.type(within(section).getByLabelText(FIELD_LABELS.locations), 'Bengaluru{Enter}Remote{Enter}')
    await user.click(within(section).getByRole('checkbox', { name: JOB_TYPE_LABELS.FULL_TIME }))
    await user.click(within(section).getByRole('checkbox', { name: JOB_TYPE_LABELS.INTERNSHIP }))
    await user.click(within(section).getByRole('button', { name: SAVE }))

    await waitFor(() => expect(fake.saved).toHaveLength(1), LOAD_WAIT)
    expect(fake.saved[0]).toEqual({
      roles: ['Backend developer'],
      skills: ['Node.js', 'MongoDB'],
      experienceYears: 0.5,
      summary: 'Final-year B.Tech student.',
      locations: ['Bengaluru', 'Remote'],
      jobTypes: ['FULL_TIME', 'INTERNSHIP'],
    })
    expect(await screen.findByText(SAVED)).toBeInTheDocument()
    expect(await within(section).findByRole('button', { name: EDIT }, LOAD_WAIT)).toBeInTheDocument()
  })

  it('shows a readable summary of the saved preferences', async () => {
    const preferences = makeJobPreferences()
    const { section } = await openProfile(preferences)

    expect(section).toHaveTextContent(FIELD_LABELS.roles)
    expect(section).toHaveTextContent('Backend developer')
    expect(section).toHaveTextContent(FIELD_LABELS.skills)
    expect(section).toHaveTextContent('Node.js, MongoDB')
    expect(section).toHaveTextContent(FIELD_LABELS.experienceYears)
    expect(section).toHaveTextContent('0.5 years')
    expect(section).toHaveTextContent(FIELD_LABELS.summary)
    expect(section).toHaveTextContent('Final-year B.Tech student. Built a job tracker with Express.')
    expect(section).toHaveTextContent(FIELD_LABELS.locations)
    expect(section).toHaveTextContent('Bengaluru, Remote')
    expect(section).toHaveTextContent(FIELD_LABELS.jobTypes)
    expect(section).toHaveTextContent('Full-time, Internship')
    expect(within(section).getByRole('button', { name: EDIT })).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: REMOVE })).toBeInTheDocument()
    expect(within(section).queryByLabelText(FIELD_LABELS.roles)).not.toBeInTheDocument()
  })

  it('leaves empty fields out of the summary', async () => {
    const { section } = await openProfile(
      makeJobPreferences({ roles: ['Data analyst'], skills: [], experienceYears: null, summary: null, locations: [], jobTypes: [] }),
    )

    expect(section).toHaveTextContent('Data analyst')
    expect(within(section).queryByText(FIELD_LABELS.skills)).not.toBeInTheDocument()
    expect(within(section).queryByText(FIELD_LABELS.experienceYears)).not.toBeInTheDocument()
    expect(within(section).queryByText(FIELD_LABELS.summary)).not.toBeInTheDocument()
    expect(within(section).queryByText(FIELD_LABELS.locations)).not.toBeInTheDocument()
    expect(within(section).queryByText(FIELD_LABELS.jobTypes)).not.toBeInTheDocument()
  })

  it('opens the form filled with the saved values and moves focus to the first field', async () => {
    const preferences = makeJobPreferences()
    const { section } = await openProfile(preferences)
    const user = userEvent.setup()

    await user.click(within(section).getByRole('button', { name: EDIT }))

    const roles = await within(section).findByLabelText(FIELD_LABELS.roles, undefined, LOAD_WAIT)
    expect(roles).toHaveFocus()
    expect(within(section).getByRole('list', { name: ROLES_LIST_LABEL })).toHaveTextContent('Backend developer')
    expect(within(section).getByRole('list', { name: LOCATIONS_LIST_LABEL })).toHaveTextContent('BengaluruRemote')
    expect(within(section).getByLabelText(FIELD_LABELS.experienceYears)).toHaveValue('0.5')
    expect(within(section).getByLabelText(FIELD_LABELS.summary)).toHaveValue(preferences.summary)
    expect(within(section).getByRole('checkbox', { name: JOB_TYPE_LABELS.FULL_TIME })).toBeChecked()
    expect(within(section).getByRole('checkbox', { name: JOB_TYPE_LABELS.PART_TIME })).not.toBeChecked()
    expect(within(section).getByRole('checkbox', { name: JOB_TYPE_LABELS.INTERNSHIP })).toBeChecked()
    expect(within(section).getByRole('checkbox', { name: JOB_TYPE_LABELS.CONTRACT })).not.toBeChecked()
    expect(within(section).getByRole('button', { name: CANCEL })).toBeInTheDocument()
  })

  it('discards changes on cancel and shows the saved values again', async () => {
    const preferences = makeJobPreferences()
    const { fake, section } = await openProfile(preferences)
    const user = userEvent.setup()

    await user.click(within(section).getByRole('button', { name: EDIT }))
    const summary = await within(section).findByLabelText(FIELD_LABELS.summary, undefined, LOAD_WAIT)
    await user.clear(summary)
    await user.type(summary, 'Changed')
    const years = within(section).getByLabelText(FIELD_LABELS.experienceYears)
    await user.clear(years)
    await user.type(years, '9')
    await user.click(within(section).getByRole('button', { name: CANCEL }))

    const edit = await within(section).findByRole('button', { name: EDIT }, LOAD_WAIT)
    expect(within(section).queryByLabelText(FIELD_LABELS.summary)).not.toBeInTheDocument()
    expect(fake.saved).toEqual([])
    await waitFor(() => expect(edit).toHaveFocus())

    await user.click(edit)
    expect(await within(section).findByLabelText(FIELD_LABELS.summary, undefined, LOAD_WAIT)).toHaveValue(preferences.summary)
    expect(within(section).getByLabelText(FIELD_LABELS.experienceYears)).toHaveValue('0.5')
  })

  it('sends null when the years field is cleared', async () => {
    const { fake, section } = await openProfile(makeJobPreferences({ experienceYears: 2 }))
    const user = userEvent.setup()

    await user.click(within(section).getByRole('button', { name: EDIT }))
    const years = await within(section).findByLabelText(FIELD_LABELS.experienceYears, undefined, LOAD_WAIT)
    await user.clear(years)
    await user.click(within(section).getByRole('button', { name: SAVE }))

    await waitFor(() => expect(fake.saved).toHaveLength(1), LOAD_WAIT)
    expect(fake.saved[0]?.experienceYears).toBeNull()
    await within(section).findByRole('button', { name: EDIT }, LOAD_WAIT)
    expect(within(section).queryByText(FIELD_LABELS.experienceYears)).not.toBeInTheDocument()
  })

  it('requires a role or a skill, shows the message on Roles and sends nothing', async () => {
    const { fake, section } = await openProfile(null)
    const user = userEvent.setup()

    await user.type(within(section).getByLabelText(FIELD_LABELS.experienceYears), '2')
    await user.type(within(section).getByLabelText(FIELD_LABELS.summary), 'Some study')
    await user.click(within(section).getByRole('button', { name: SAVE }))

    expect(await within(section).findByText(NO_ROLE_OR_SKILL)).toBeInTheDocument()
    expect(within(section).getByLabelText(FIELD_LABELS.roles)).toBeInvalid()
    expect(fake.saved).toEqual([])
  })

  it('takes the missing role message away once a skill is added', async () => {
    const { section } = await openProfile(null)
    const user = userEvent.setup()
    await user.click(within(section).getByRole('button', { name: SAVE }))
    expect(await within(section).findByText(NO_ROLE_OR_SKILL)).toBeInTheDocument()

    await user.type(within(section).getByLabelText(FIELD_LABELS.skills), 'SQL{Enter}')

    await waitFor(() => expect(within(section).queryByText(NO_ROLE_OR_SKILL)).not.toBeInTheDocument())
  })

  it('refuses years that are not a number instead of saving none', async () => {
    const { fake, section } = await openProfile(null)
    const user = userEvent.setup()

    await user.type(within(section).getByLabelText(FIELD_LABELS.roles), 'Data analyst{Enter}')
    await user.type(within(section).getByLabelText(FIELD_LABELS.experienceYears), '1.2.3')
    await user.click(within(section).getByRole('button', { name: SAVE }))

    expect(await within(section).findByText(YEARS_INVALID)).toBeInTheDocument()
    expect(within(section).getByLabelText(FIELD_LABELS.experienceYears)).toHaveValue('1.2.3')
    expect(fake.saved).toEqual([])
  })

  it('shows a server field error on its field and keeps what was typed', async () => {
    const { section } = await openProfile(null)
    const user = userEvent.setup()
    server.use(
      http.post('*/api/job-preferences', () =>
        HttpResponse.json(
          {
            success: false,
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Request validation failed',
              details: [{ path: 'summary', message: 'Experience and education is too long' }],
            },
          },
          { status: 400 },
        ),
      ),
    )

    await user.type(within(section).getByLabelText(FIELD_LABELS.roles), 'Backend developer{Enter}')
    await user.type(within(section).getByLabelText(FIELD_LABELS.summary), 'Keep this text')
    await user.click(within(section).getByRole('button', { name: SAVE }))

    expect(await within(section).findByText('Experience and education is too long')).toBeInTheDocument()
    const summary = within(section).getByLabelText(FIELD_LABELS.summary)
    expect(summary).toBeInvalid()
    expect(summary).toHaveValue('Keep this text')
  })

  it('shows a save error that names no field in the form and keeps what was typed', async () => {
    const { section } = await openProfile(null)
    const user = userEvent.setup()
    server.use(
      http.post('*/api/job-preferences', () =>
        HttpResponse.json({ success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'Could not save your preferences' } }, { status: 500 }),
      ),
    )

    await user.type(within(section).getByLabelText(FIELD_LABELS.roles), 'Backend developer{Enter}')
    await user.type(within(section).getByLabelText(FIELD_LABELS.summary), 'Keep this text')
    await user.click(within(section).getByRole('button', { name: SAVE }))

    expect(await within(section).findByRole('alert')).toHaveTextContent('Could not save your preferences')
    expect(within(section).getByLabelText(FIELD_LABELS.summary)).toHaveValue('Keep this text')
  })

  it('says so when loading fails, and loads again from Try again', async () => {
    server.use(
      meSignedIn(),
      http.get('*/api/job-preferences', () =>
        HttpResponse.json({ success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'Nope' } }, { status: 500 }),
      ),
    )
    renderApp('/profile')
    const section = await screen.findByRole('region', { name: SECTION_TITLE }, LOAD_WAIT)

    expect(await within(section).findByText(LOAD_FAILED, undefined, LOAD_WAIT)).toBeInTheDocument()
    server.use(...fakeJobPreferencesServer(makeJobPreferences()).handlers)
    await userEvent.click(within(section).getByRole('button', { name: TRY_AGAIN }))

    expect(await within(section).findByRole('button', { name: EDIT }, LOAD_WAIT)).toBeInTheDocument()
  })

  it('removes preferences only after confirming, then offers the form again', async () => {
    const { fake, section } = await openProfile(makeJobPreferences())
    const user = userEvent.setup()

    await user.click(within(section).getByRole('button', { name: REMOVE }))
    const dialog = await screen.findByRole('alertdialog')
    expect(fake.state.preferences).not.toBeNull()
    await user.click(within(dialog).getByRole('button', { name: REMOVE }))

    expect(await screen.findByText(REMOVED)).toBeInTheDocument()
    await waitFor(() => expect(fake.state.preferences).toBeNull())
    expect(await within(section).findByLabelText(FIELD_LABELS.roles, undefined, LOAD_WAIT)).toBeInTheDocument()
    await waitFor(() => expect(within(section).getByRole('heading', { name: SECTION_TITLE })).toHaveFocus())
  })

  it('keeps the preferences and the question open when removing fails', async () => {
    const { section } = await openProfile(makeJobPreferences())
    const user = userEvent.setup()
    server.use(
      http.delete('*/api/job-preferences', () =>
        HttpResponse.json({ success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'Could not remove' } }, { status: 500 }),
      ),
    )

    await user.click(within(section).getByRole('button', { name: REMOVE }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: REMOVE }))

    expect(await screen.findByText(REMOVE_FAILED, undefined, LOAD_WAIT)).toBeInTheDocument()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: CANCEL }))

    expect(await within(section).findByRole('button', { name: EDIT }, LOAD_WAIT)).toBeInTheDocument()
  })

  it('keeps text typed in a tag box but not yet added when saving', async () => {
    const { fake, section } = await openProfile(null)
    const user = userEvent.setup()

    await user.type(within(section).getByLabelText(FIELD_LABELS.roles), 'Data analyst')
    await user.click(within(section).getByRole('button', { name: SAVE }))

    await waitFor(() => expect(fake.saved).toHaveLength(1), LOAD_WAIT)
    expect(fake.saved[0]?.roles).toEqual(['Data analyst'])
  })

  describe('accessibility', () => {
    it('has no violations with nothing saved', async () => {
      await openProfile(null)

      await expectNoAxeViolations()
    }, SLOW)

    it('has no violations while editing saved preferences', async () => {
      const { section } = await openProfile(makeJobPreferences())
      await userEvent.click(within(section).getByRole('button', { name: EDIT }))
      await within(section).findByLabelText(FIELD_LABELS.summary, undefined, LOAD_WAIT)

      await expectNoAxeViolations()
    }, SLOW)
  })
})

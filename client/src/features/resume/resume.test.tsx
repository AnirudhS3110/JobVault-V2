import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse, type RequestHandler } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KEY_LABEL, SAVE_KEY } from '@/features/ai-key/ai-key-copy'
import {
  CANCEL,
  EDIT,
  FIELD_LABELS,
  JOB_TYPE_LABELS,
  LOCATIONS_LIST_LABEL,
  ROLES_LIST_LABEL,
  SAVE,
  SECTION_TITLE as PREFERENCES_TITLE,
  SKILLS_LIST_LABEL,
} from '@/features/job-preferences/job-preferences-copy'
import type { JobPreferences } from '@/features/job-preferences/job-preferences-api'
import { toJobPreferencesFormValues } from '@/features/job-preferences/job-preferences-schema'
import type { Resume } from '@/features/resume/resume-api'
import { mergeResumeDraft } from '@/features/resume/resume-draft'
import {
  AI_HELP_LINK,
  DRAFT_CLEAR_FAILED,
  DRAFT_NOTICE_BODY,
  DRAFT_NOTICE_TITLE,
  DRAFT_WAITING_TITLE,
  DISCARD_DRAFT,
  FILE_EMPTY,
  FILE_HELP,
  FILE_LABEL,
  FILE_NOT_PDF,
  FILE_TOO_LARGE,
  KEY_NEEDED_BODY,
  KEY_NEEDED_TITLE,
  LOAD_FAILED,
  NOTHING_FOUND_TITLE,
  PRIVACY,
  READ_AGAIN,
  READING_BODY,
  READING_TITLE,
  REMOVE,
  REMOVE_BODY,
  REVIEW_DRAFT,
  REPLACE,
  TITLE,
  TRY_AGAIN,
  uploadedOn,
} from '@/features/resume/resume-copy'
import { LOAD_WAIT, advance, startClock } from '@/test/add-job-helpers'
import { aiKeyUnavailable, fakeAiKeyServer, makeAiKey } from '@/test/ai-key-handlers'
import { meSignedIn } from '@/test/auth-handlers'
import { expectNoAxeViolations } from '@/test/axe'
import { fakeJobPreferencesServer, makeJobPreferences } from '@/test/job-preferences-handlers'
import {
  fakeResumeServer,
  makeResume,
  makeResumeDraft,
  makeResumeFailure,
  resumeError,
  resumeFailureMessages,
  type ResumeServer,
} from '@/test/resume-handlers'
import { server } from '@/test/msw-server'
import { renderApp } from '@/test/render'

// Rendering the whole profile and running axe in jsdom can take a few seconds on a busy machine.
vi.setConfig({ testTimeout: 20_000 })

const SLOW = 20_000
const UPLOAD_DATE = '2026-12-21T10:00:00.000Z'
const PDF_BYTES = new TextEncoder().encode('%PDF-1.4\n% test resume\n')
const KEY = 'fake-gemini-key-000000009z8y'

const failureMessage = (code: string) => resumeFailureMessages[code] ?? ''

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

type PreferencesFake = ReturnType<typeof fakeJobPreferencesServer>
type KeysFake = ReturnType<typeof fakeAiKeyServer>

interface OpenProfileOptions {
  preferences?: JobPreferences | null
  resume?: Resume | null
  resumeAvailable?: boolean
  aiKey?: Parameters<typeof fakeAiKeyServer>[0]
  aiKeyAvailable?: boolean
  beforeRender?: (fakes: { prefs: PreferencesFake; resumeServer: ResumeServer; keys: KeysFake | null }) => void
}

async function openProfile({
  preferences = null,
  resume = null,
  resumeAvailable = true,
  aiKey = makeAiKey(),
  aiKeyAvailable = true,
  beforeRender,
}: OpenProfileOptions = {}) {
  const prefs = fakeJobPreferencesServer(preferences)
  const resumeServer = fakeResumeServer({ available: resumeAvailable, resume })
  const keys = aiKeyAvailable ? fakeAiKeyServer(aiKey) : null
  const handlers: RequestHandler[] = [
    meSignedIn(),
    ...prefs.handlers,
    ...resumeServer.handlers,
    ...(keys ? keys.handlers : [aiKeyUnavailable]),
  ]
  server.use(...handlers)
  beforeRender?.({ prefs, resumeServer, keys })
  const view = renderApp('/profile')
  const section = await screen.findByRole('region', { name: PREFERENCES_TITLE }, LOAD_WAIT)
  await waitFor(() => {
    const ready = within(section).queryByRole('button', { name: EDIT }) ?? within(section).queryByLabelText(FIELD_LABELS.roles)
    expect(ready).toBeInTheDocument()
  }, LOAD_WAIT)
  return { prefs, resumeServer, keys, section, ...view }
}

function pdfFile(name = 'resume.pdf', type = 'application/pdf', bytes = PDF_BYTES): File {
  return new File([bytes], name, { type })
}

function fileOfSize(size: number, name = 'resume.pdf', type = 'application/pdf'): File {
  const bytes = new Uint8Array(size)
  bytes.set(PDF_BYTES.subarray(0, Math.min(PDF_BYTES.length, size)))
  return new File([bytes], name, { type })
}

describe('mergeResumeDraft', () => {
  it('takes every draft value when the draft filled it', () => {
    const saved = makeJobPreferences()
    const draft = makeResumeDraft({
      roles: ['Data analyst'],
      skills: ['SQL'],
      experienceYears: 1,
      summary: 'Read from the resume.',
      locations: ['Remote'],
      jobTypes: ['CONTRACT'],
    })

    expect(mergeResumeDraft(saved, draft)).toEqual({
      roles: ['Data analyst'],
      skills: ['SQL'],
      experienceYears: '1',
      summary: 'Read from the resume.',
      locations: ['Remote'],
      jobTypes: ['CONTRACT'],
    })
  })

  it('keeps the saved value for empty lists and null fields', () => {
    const saved = makeJobPreferences()
    const draft = makeResumeDraft({
      roles: [],
      skills: [],
      experienceYears: null,
      summary: null,
      locations: [],
      jobTypes: [],
    })

    expect(mergeResumeDraft(saved, draft)).toEqual(toJobPreferencesFormValues(saved))
  })

  it('merges field by field', () => {
    const saved = makeJobPreferences({
      roles: ['Saved role'],
      skills: ['Saved skill'],
      experienceYears: 2,
      summary: 'Saved summary',
      locations: ['Saved city'],
      jobTypes: ['FULL_TIME'],
    })
    const draft = makeResumeDraft({
      roles: ['Draft role'],
      skills: [],
      experienceYears: 0,
      summary: null,
      locations: ['Remote'],
      jobTypes: ['INTERNSHIP'],
    })

    expect(mergeResumeDraft(saved, draft)).toEqual({
      roles: ['Draft role'],
      skills: ['Saved skill'],
      experienceYears: '0',
      summary: 'Saved summary',
      locations: ['Remote'],
      jobTypes: ['INTERNSHIP'],
    })
  })

  it.each([
    ['draft 0 over saved 4', 4, 0, '0'],
    ['saved 0 over draft null', 0, null, '0'],
    ['draft 0 over saved null', null, 0, '0'],
    ['saved 2 over draft null', 2, null, '2'],
  ])('treats 0 years as a value: %s', (_name, savedYears, draftYears, expected) => {
    const saved = makeJobPreferences({ experienceYears: savedYears })
    const draft = makeResumeDraft({ experienceYears: draftYears })

    expect(mergeResumeDraft(saved, draft).experienceYears).toBe(expected)
  })

  it('works with no saved preferences', () => {
    const draft = makeResumeDraft({
      roles: ['Draft role'],
      skills: [],
      experienceYears: 0,
      summary: null,
      locations: [],
      jobTypes: [],
    })

    expect(mergeResumeDraft(null, draft)).toEqual({
      roles: ['Draft role'],
      skills: [],
      experienceYears: '0',
      summary: '',
      locations: [],
      jobTypes: [],
    })
  })

  it('keeps the saved summary when the draft summary is blank', () => {
    const saved = makeJobPreferences({ summary: 'Saved summary' })
    const draft = makeResumeDraft({ summary: '' })

    expect(mergeResumeDraft(saved, draft).summary).toBe('Saved summary')
  })
})

describe('Resume on the profile page', () => {
  it('shows nothing when the server cannot read resumes, and preferences still save', async () => {
    const { prefs, section } = await openProfile({ resumeAvailable: false })
    const user = userEvent.setup()

    expect(within(section).queryByRole('heading', { name: TITLE })).not.toBeInTheDocument()
    expect(within(section).queryByLabelText(FILE_LABEL)).not.toBeInTheDocument()

    await user.type(within(section).getByLabelText(FIELD_LABELS.roles), 'Backend developer{Enter}')
    await user.click(within(section).getByRole('button', { name: SAVE }))
    await waitFor(() => expect(prefs.saved).toHaveLength(1), LOAD_WAIT)
  })

  it('shows a notice with retry when loading fails, and the preferences form keeps working', async () => {
    const { prefs, section } = await openProfile({
      beforeRender: () => {
        server.use(
          http.get('*/api/resume', () => resumeError(400, 'VALIDATION_ERROR', 'Could not load your resume.'), {
            once: true,
          }),
        )
      },
    })
    const user = userEvent.setup()

    expect(await within(section).findByText(LOAD_FAILED, undefined, LOAD_WAIT)).toBeInTheDocument()
    const retry = within(section).getByRole('button', { name: TRY_AGAIN })

    await user.type(within(section).getByLabelText(FIELD_LABELS.roles), 'Backend developer{Enter}')
    await user.click(within(section).getByRole('button', { name: SAVE }))
    await waitFor(() => expect(prefs.saved).toHaveLength(1), LOAD_WAIT)

    await user.click(retry)
    expect(await within(section).findByLabelText(FILE_LABEL, undefined, LOAD_WAIT)).toBeInTheDocument()
  })

  it('shows the privacy statement and a labelled PDF picker before upload', async () => {
    const { section } = await openProfile()

    expect(await within(section).findByRole('heading', { name: TITLE }, LOAD_WAIT)).toBeInTheDocument()
    expect(within(section).getByText(PRIVACY)).toBeInTheDocument()
    const input = within(section).getByLabelText(FILE_LABEL)
    expect(input).toHaveAttribute('type', 'file')
    expect(within(section).getByText(FILE_HELP)).toBeInTheDocument()
    expect(input).toBeEnabled()
  })

  it.each([null, makeAiKey({ status: 'REJECTED' })])(
    'points to AI help without a working key (%s) without offering the picker',
    async (aiKey) => {
      const { section } = await openProfile({ aiKey })

      expect(await within(section).findByText(KEY_NEEDED_TITLE, undefined, LOAD_WAIT)).toBeInTheDocument()
      expect(within(section).getByText(KEY_NEEDED_BODY)).toBeInTheDocument()
      expect(within(section).queryByLabelText(FILE_LABEL)).not.toBeInTheDocument()

      const link = within(section).getByRole('link', { name: AI_HELP_LINK })
      await userEvent.click(link)
      await waitFor(() => expect(screen.getByRole('heading', { name: 'AI help' })).toHaveFocus())
    },
  )

  it('shows the picker as soon as a key is saved in AI help', async () => {
    const { keys, section } = await openProfile({ aiKey: null })
    const user = userEvent.setup()

    expect(await within(section).findByText(KEY_NEEDED_TITLE, undefined, LOAD_WAIT)).toBeInTheDocument()
    expect(within(section).queryByLabelText(FILE_LABEL)).not.toBeInTheDocument()

    const aiHelp = screen.getByRole('region', { name: 'AI help' })
    await user.type(within(aiHelp).getByLabelText(KEY_LABEL), KEY)
    await user.click(within(aiHelp).getByRole('button', { name: SAVE_KEY }))

    expect(await within(section).findByLabelText(FILE_LABEL, undefined, LOAD_WAIT)).toBeInTheDocument()
    expect(keys?.saved).toEqual([KEY])
  })

  it('keeps a stored resume removable without a working key', async () => {
    const { resumeServer, section } = await openProfile({ resume: makeResume(), aiKey: null })
    const user = userEvent.setup()

    expect(await within(section).findByText(uploadedOn('21 Dec 2026'), undefined, LOAD_WAIT)).toBeInTheDocument()
    expect(within(section).queryByLabelText(FILE_LABEL)).not.toBeInTheDocument()
    expect(within(section).queryByRole('button', { name: READ_AGAIN })).not.toBeInTheDocument()
    expect(within(section).queryByRole('button', { name: REPLACE })).not.toBeInTheDocument()

    await user.click(within(section).getByRole('button', { name: REMOVE }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent(REMOVE_BODY)
    expect(dialog).toHaveTextContent('saved job preferences stay')
    await user.click(within(dialog).getByRole('button', { name: REMOVE }))

    await waitFor(() => expect(resumeServer.counts.remove).toBe(1), LOAD_WAIT)
    expect(resumeServer.state.resume).toBeNull()
    expect(within(section).queryByRole('button', { name: REMOVE })).not.toBeInTheDocument()
  })

  it('refuses a file that is not a PDF, is empty, or is larger than 5 MB', async () => {
    const { resumeServer, section } = await openProfile()
    // As when a person switches the file dialog to "All files".
    const user = userEvent.setup({ applyAccept: false })
    const input = await within(section).findByLabelText(FILE_LABEL, undefined, LOAD_WAIT)
    expect(input).toHaveAttribute('accept', 'application/pdf,.pdf')

    await user.upload(input, new File(['hello'], 'resume.txt', { type: 'text/plain' }))
    expect(await within(section).findByText(FILE_NOT_PDF)).toBeInTheDocument()

    await user.upload(input, pdfFile('empty.pdf', 'application/pdf', new Uint8Array()))
    expect(await within(section).findByText(FILE_EMPTY)).toBeInTheDocument()

    await user.upload(input, fileOfSize(5 * 1024 * 1024 + 1, 'big.pdf'))
    expect(await within(section).findByText(FILE_TOO_LARGE)).toBeInTheDocument()

    expect(resumeServer.uploads).toHaveLength(0)
    expect(input).toHaveValue('')
  })

  it('sends the exact PDF bytes with Content-Type application/pdf', async () => {
    const { resumeServer, section } = await openProfile()
    const user = userEvent.setup()
    const input = await within(section).findByLabelText(FILE_LABEL, undefined, LOAD_WAIT)
    const file = pdfFile('resume.pdf', 'application/pdf', PDF_BYTES)

    await user.upload(input, file)

    await waitFor(() => expect(resumeServer.uploads).toHaveLength(1), LOAD_WAIT)
    expect(resumeServer.uploads[0]?.contentType).toBe('application/pdf')
    expect(Array.from(resumeServer.uploads[0]?.bytes ?? [])).toEqual(Array.from(PDF_BYTES))
    expect(resumeServer.state.resume?.status).toBe('QUEUED')
    expect(await within(section).findByText(READING_TITLE, undefined, LOAD_WAIT)).toBeInTheDocument()
    expect(within(section).getByText(READING_BODY)).toBeInTheDocument()
    expect(within(section).queryByText(/%/)).not.toBeInTheDocument()
  })

  it.each([
    ['by type', pdfFile('resume', 'application/pdf')],
    ['by .pdf extension', pdfFile('resume.pdf', '')],
  ])('accepts a PDF %s', async (_name, file) => {
    const { resumeServer, section } = await openProfile()
    const user = userEvent.setup()
    const input = await within(section).findByLabelText(FILE_LABEL, undefined, LOAD_WAIT)

    await user.upload(input, file)

    await waitFor(() => expect(resumeServer.uploads).toHaveLength(1), LOAD_WAIT)
    expect(await within(section).findByText(READING_TITLE, undefined, LOAD_WAIT)).toBeInTheDocument()
  })

  it('lets the same file be chosen again after an upload error', async () => {
    const { resumeServer, section } = await openProfile()
    const user = userEvent.setup()
    const input = await within(section).findByLabelText(FILE_LABEL, undefined, LOAD_WAIT)
    const file = pdfFile()

    server.use(
      http.post('*/api/resume', () => resumeError(500, 'INTERNAL_SERVER_ERROR', 'Upload failed. Try again.'), {
        once: true,
      }),
    )
    await user.upload(input, file)
    expect(await within(section).findByText('Upload failed. Try again.')).toBeInTheDocument()

    await user.upload(input, file)
    await waitFor(() => expect(resumeServer.uploads).toHaveLength(1), LOAD_WAIT)
    expect(await within(section).findByText(READING_TITLE, undefined, LOAD_WAIT)).toBeInTheDocument()
  })

  it('polls every 2 seconds while queued or processing and stops when the resume is ready', async () => {
    startClock()
    const { resumeServer, section } = await openProfile({ resume: makeResume({ status: 'QUEUED' }) })

    await within(section).findByText(READING_TITLE, undefined, LOAD_WAIT)
    await waitFor(() => expect(resumeServer.counts.get).toBe(1), LOAD_WAIT)

    await advance(1900)
    expect(resumeServer.counts.get).toBe(1)
    await advance(200)
    expect(resumeServer.counts.get).toBe(2)

    resumeServer.state.resume = makeResume({ status: 'PROCESSING' })
    await advance(2000)
    expect(resumeServer.counts.get).toBe(3)

    resumeServer.state.resume = makeResume({ status: 'READY', draft: null })
    await advance(2000)
    expect(resumeServer.counts.get).toBe(4)
    await within(section).findByRole('button', { name: READ_AGAIN }, LOAD_WAIT)

    const count = resumeServer.counts.get
    await advance(60_000)
    expect(resumeServer.counts.get).toBe(count)
  })

  it('stops polling when the page is left', async () => {
    startClock()
    const { resumeServer, unmount } = await openProfile({ resume: makeResume({ status: 'QUEUED' }) })

    await waitFor(() => expect(resumeServer.counts.get).toBe(1), LOAD_WAIT)
    await advance(4100)
    const count = resumeServer.counts.get
    expect(count).toBeGreaterThanOrEqual(2)

    unmount()
    await advance(60_000)
    expect(resumeServer.counts.get).toBe(count)
  })

  it('announces the reading status once and does not remount it on every poll', async () => {
    startClock()
    const { resumeServer, section } = await openProfile({ resume: makeResume({ status: 'QUEUED' }) })

    const title = await within(section).findByText(READING_TITLE, undefined, LOAD_WAIT)
    const status = title.closest('[role="status"]')
    expect(status).not.toBeNull()
    expect(status).toHaveTextContent(READING_BODY)

    resumeServer.state.resume = makeResume({ status: 'PROCESSING' })
    await advance(2000)
    await waitFor(() => expect(resumeServer.counts.get).toBeGreaterThanOrEqual(2), LOAD_WAIT)

    expect(within(section).getByText(READING_TITLE).closest('[role="status"]')).toBe(status)
    expect(status).toHaveTextContent(READING_BODY)
  })

  it('disables reading and replacing while reading, but removes the resume while it is being read', async () => {
    const { resumeServer, section } = await openProfile({ resume: makeResume({ status: 'PROCESSING' }) })
    const user = userEvent.setup()

    await within(section).findByText(READING_TITLE, undefined, LOAD_WAIT)
    expect(within(section).getByRole('button', { name: READ_AGAIN })).toBeDisabled()
    expect(within(section).getByRole('button', { name: REPLACE })).toBeDisabled()
    const remove = within(section).getByRole('button', { name: REMOVE })
    expect(remove).toBeEnabled()

    await user.click(remove)
    const dialog = await screen.findByRole('alertdialog')
    expect(resumeServer.state.resume).not.toBeNull()
    expect(dialog).toHaveTextContent('saved job preferences stay')
    await user.click(within(dialog).getByRole('button', { name: REMOVE }))

    await waitFor(() => expect(resumeServer.counts.remove).toBe(1), LOAD_WAIT)
    expect(resumeServer.state.resume).toBeNull()
    expect(await within(section).findByLabelText(FILE_LABEL, undefined, LOAD_WAIT)).toBeInTheDocument()
    await waitFor(() => expect(within(section).getByRole('heading', { name: TITLE })).toHaveFocus())
  })

  it('shows the upload date with Read again, Replace and Remove for a stored resume', async () => {
    const { resumeServer, section } = await openProfile({
      resume: makeResume({ status: 'READY', uploadedAt: UPLOAD_DATE }),
    })
    const user = userEvent.setup()

    expect(await within(section).findByText(uploadedOn('21 Dec 2026'), undefined, LOAD_WAIT)).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: READ_AGAIN })).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: REPLACE })).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: REMOVE })).toBeInTheDocument()

    await user.click(within(section).getByRole('button', { name: READ_AGAIN }))
    await waitFor(() => expect(resumeServer.counts.read).toBe(1), LOAD_WAIT)
    expect(resumeServer.state.resume?.status).toBe('QUEUED')
    expect(await within(section).findByText(READING_TITLE, undefined, LOAD_WAIT)).toBeInTheDocument()
  })

  it('opens the labelled picker from Replace and uploads a replacement', async () => {
    const { resumeServer, section } = await openProfile({ resume: makeResume() })
    const user = userEvent.setup()

    await within(section).findByRole('button', { name: REPLACE }, LOAD_WAIT)
    await user.click(within(section).getByRole('button', { name: REPLACE }))
    const input = await within(section).findByLabelText(FILE_LABEL, undefined, LOAD_WAIT)
    expect(input).toHaveFocus()
    expect(within(section).getByText(PRIVACY)).toBeInTheDocument()

    await user.upload(input, pdfFile())
    await waitFor(() => expect(resumeServer.uploads).toHaveLength(1), LOAD_WAIT)
    expect(await within(section).findByText(READING_TITLE, undefined, LOAD_WAIT)).toBeInTheDocument()
  })

  describe('a failed read', () => {
    const RETRY_CODES = ['RATE_LIMITED', 'TIMEOUT', 'READ_FAILED', 'QUEUE_UNAVAILABLE']

    it.each(RETRY_CODES)('offers Read again after %s and shows the server message', async (code) => {
      const { resumeServer, section } = await openProfile({ resume: makeResumeFailure(code) })
      const user = userEvent.setup()
      const message = failureMessage(code)

      expect(await within(section).findByText(message, undefined, LOAD_WAIT)).toBeInTheDocument()
      const retry = within(section).getByRole('button', { name: READ_AGAIN })
      expect(retry).toBeEnabled()

      await user.click(retry)
      await waitFor(() => expect(resumeServer.counts.read).toBe(1), LOAD_WAIT)
      expect(resumeServer.state.resume?.status).toBe('QUEUED')
      expect(await within(section).findByText(READING_TITLE, undefined, LOAD_WAIT)).toBeInTheDocument()
    })

    it('offers another file as well after READ_FAILED, because some files fail every time', async () => {
      const { section } = await openProfile({ resume: makeResumeFailure('READ_FAILED') })

      expect(await within(section).findByLabelText(FILE_LABEL, undefined, LOAD_WAIT)).toBeInTheDocument()
      expect(within(section).getByRole('button', { name: READ_AGAIN })).toBeEnabled()
    })

    it('offers another file after NOTHING_FOUND', async () => {
      const { section } = await openProfile({ resume: makeResumeFailure('NOTHING_FOUND') })

      expect(await within(section).findByText(failureMessage('NOTHING_FOUND'), undefined, LOAD_WAIT)).toBeInTheDocument()
      expect(within(section).getByText(NOTHING_FOUND_TITLE)).toBeInTheDocument()
      expect(within(section).getByLabelText(FILE_LABEL)).toBeInTheDocument()
    })

    it.each(['AI_KEY_MISSING', 'AI_KEY_REJECTED'])('points to AI help after %s', async (code) => {
      const { section } = await openProfile({
        resume: makeResumeFailure(code),
        aiKey: code === 'AI_KEY_REJECTED' ? makeAiKey({ status: 'REJECTED' }) : null,
      })

      expect(await within(section).findByText(failureMessage(code), undefined, LOAD_WAIT)).toBeInTheDocument()
      expect(within(section).getByRole('link', { name: AI_HELP_LINK })).toBeInTheDocument()
      expect(within(section).queryByRole('button', { name: READ_AGAIN })).not.toBeInTheDocument()
      expect(within(section).getByRole('button', { name: REMOVE })).toBeInTheDocument()
    })

    it('refreshes the AI key state when a read ends with AI_KEY_REJECTED', async () => {
      startClock()
      let keyGets = 0
      const keys = fakeAiKeyServer(makeAiKey())
      const prefs = fakeJobPreferencesServer(null)
      const resumeServer = fakeResumeServer({ resume: makeResume({ status: 'QUEUED' }) })
      server.use(meSignedIn(), ...prefs.handlers, ...resumeServer.handlers, ...keys.handlers)
      server.use(
        http.get('*/api/ai-key', () => {
          keyGets += 1
          return HttpResponse.json({ success: true, data: keys.state })
        }),
      )
      renderApp('/profile')

      await screen.findByText(READING_TITLE, undefined, LOAD_WAIT)
      expect(keyGets).toBe(1)

      keys.state.key = makeAiKey({ status: 'REJECTED' })
      resumeServer.state.resume = makeResumeFailure('AI_KEY_REJECTED')
      await advance(2000)

      expect(await screen.findByText(failureMessage('AI_KEY_REJECTED'), undefined, LOAD_WAIT)).toBeInTheDocument()
      await waitFor(() => expect(keyGets).toBeGreaterThan(1), LOAD_WAIT)
      expect(screen.getByRole('link', { name: AI_HELP_LINK })).toBeInTheDocument()
      expect(screen.queryByLabelText(FILE_LABEL)).not.toBeInTheDocument()
    })
  })

  describe('every POST error', () => {
    it('shows each upload error in a useful way', async () => {
      const { section } = await openProfile()
      const user = userEvent.setup()
      const cases = [
        { status: 400, code: 'RESUME_INVALID', message: 'The file is empty or is not a PDF.' },
        { status: 409, code: 'AI_KEY_REQUIRED', message: 'Add a working Gemini key first.' },
        { status: 413, code: 'RESUME_TOO_LARGE', message: 'A resume can be at most 5 MB.' },
        { status: 415, code: 'RESUME_TYPE_NOT_SUPPORTED', message: 'Only PDF files can be read.' },
        { status: 429, code: 'RESUME_LIMIT_REACHED', message: 'You started too many reads today.' },
        { status: 503, code: 'RESUME_UNAVAILABLE', message: 'Reading resumes is unavailable right now.' },
      ]

      for (const { status, code, message } of cases) {
        server.use(http.post('*/api/resume', () => resumeError(status, code, message), { once: true }))
        const input = await within(section).findByLabelText(FILE_LABEL, undefined, LOAD_WAIT)
        await user.upload(input, pdfFile(`resume-${code}.pdf`))
        expect(await within(section).findByText(message, undefined, LOAD_WAIT)).toBeInTheDocument()
        if (code === 'AI_KEY_REQUIRED') {
          expect(within(section).getByRole('link', { name: AI_HELP_LINK })).toBeInTheDocument()
        } else {
          expect(within(section).getByLabelText(FILE_LABEL)).toBeInTheDocument()
        }
      }
    })

    it('shows each read-start error in a useful way', async () => {
      const { section } = await openProfile({ resume: makeResume() })
      const user = userEvent.setup()
      const cases = [
        { status: 404, code: 'NOT_FOUND', message: 'No resume is stored.' },
        { status: 409, code: 'RESUME_BUSY', message: 'Your resume is already being read.' },
        { status: 409, code: 'AI_KEY_REQUIRED', message: 'Add a working Gemini key first.' },
        { status: 429, code: 'RESUME_LIMIT_REACHED', message: 'You started too many reads today.' },
        { status: 503, code: 'RESUME_UNAVAILABLE', message: 'Reading resumes is unavailable right now.' },
      ]

      for (const { status, code, message } of cases) {
        server.use(http.post('*/api/resume/read', () => resumeError(status, code, message), { once: true }))
        await user.click(await within(section).findByRole('button', { name: READ_AGAIN }, LOAD_WAIT))
        expect(await within(section).findByText(message, undefined, LOAD_WAIT)).toBeInTheDocument()
        if (code === 'AI_KEY_REQUIRED') {
          expect(within(section).getByRole('link', { name: AI_HELP_LINK })).toBeInTheDocument()
        }
      }
    })
  })

  describe('a draft', () => {
    it('opens the form from a ready draft, merging empty fields with saved preferences, and clears the draft on save', async () => {
      const preferences = makeJobPreferences({
        roles: ['Saved role'],
        skills: ['Saved skill'],
        experienceYears: 3,
        summary: 'Saved summary',
        locations: ['Saved city'],
        jobTypes: ['FULL_TIME'],
      })
      const draft = makeResumeDraft({
        roles: ['Draft role'],
        skills: [],
        experienceYears: 0,
        summary: null,
        locations: ['Remote'],
        jobTypes: [],
      })
      const { prefs, resumeServer, section } = await openProfile({
        preferences,
        resume: makeResume({ status: 'READY', draft }),
      })
      const user = userEvent.setup()

      const roles = await within(section).findByLabelText(FIELD_LABELS.roles, undefined, LOAD_WAIT)
      // The page has just been opened: focus stays with the page heading.
      expect(roles).not.toHaveFocus()
      expect(within(section).getByRole('list', { name: ROLES_LIST_LABEL })).toHaveTextContent('Draft role')
      expect(within(section).getByRole('list', { name: SKILLS_LIST_LABEL })).toHaveTextContent('Saved skill')
      expect(within(section).getByLabelText(FIELD_LABELS.experienceYears)).toHaveValue('0')
      expect(within(section).getByLabelText(FIELD_LABELS.summary)).toHaveValue('Saved summary')
      expect(within(section).getByRole('list', { name: LOCATIONS_LIST_LABEL })).toHaveTextContent('Remote')
      expect(within(section).getByRole('checkbox', { name: JOB_TYPE_LABELS.FULL_TIME })).toBeChecked()
      expect(within(section).getByRole('checkbox', { name: JOB_TYPE_LABELS.INTERNSHIP })).not.toBeChecked()

      expect(within(section).getByText(DRAFT_NOTICE_TITLE)).toBeInTheDocument()
      expect(within(section).getByText(DRAFT_NOTICE_BODY)).toBeInTheDocument()
      expect(within(section).getByRole('button', { name: SAVE })).toBeInTheDocument()
      expect(within(section).getByRole('button', { name: DISCARD_DRAFT })).toBeInTheDocument()
      expect(within(section).queryByRole('button', { name: CANCEL })).not.toBeInTheDocument()

      await user.click(within(section).getByRole('button', { name: SAVE }))

      await waitFor(() => expect(prefs.saved).toHaveLength(1), LOAD_WAIT)
      expect(prefs.saved[0]).toEqual({
        roles: ['Draft role'],
        skills: ['Saved skill'],
        experienceYears: 0,
        summary: 'Saved summary',
        locations: ['Remote'],
        jobTypes: ['FULL_TIME'],
      })
      await waitFor(() => expect(resumeServer.counts.draftDelete).toBe(1), LOAD_WAIT)
      expect(resumeServer.state.resume?.draft).toBeNull()
      expect(await within(section).findByRole('button', { name: EDIT }, LOAD_WAIT)).toBeInTheDocument()
      expect(within(section).queryByText(DRAFT_NOTICE_TITLE)).not.toBeInTheDocument()
      expect(within(section).queryByLabelText(FIELD_LABELS.roles)).not.toBeInTheDocument()
      expect(within(section).getByText('Draft role')).toBeInTheDocument()
    })

    it('discards the draft without saving preferences', async () => {
      const preferences = makeJobPreferences()
      const { prefs, resumeServer, section } = await openProfile({
        preferences,
        resume: makeResume({ status: 'READY', draft: makeResumeDraft() }),
      })
      const user = userEvent.setup()

      await within(section).findByLabelText(FIELD_LABELS.roles, undefined, LOAD_WAIT)
      await user.click(within(section).getByRole('button', { name: DISCARD_DRAFT }))

      await waitFor(() => expect(resumeServer.counts.draftDelete).toBe(1), LOAD_WAIT)
      expect(resumeServer.state.resume?.draft).toBeNull()
      expect(prefs.saved).toEqual([])
      expect(prefs.state.preferences).toEqual(preferences)
      const edit = await within(section).findByRole('button', { name: EDIT }, LOAD_WAIT)
      expect(within(section).queryByText(DRAFT_NOTICE_TITLE)).not.toBeInTheDocument()
      await waitFor(() => expect(edit).toHaveFocus())
    })

    it('keeps saved preferences and does not reopen the draft when clearing fails after a save', async () => {
      const preferences = makeJobPreferences()
      const { prefs, resumeServer, section } = await openProfile({
        preferences,
        resume: makeResume({ status: 'READY', draft: makeResumeDraft({ roles: ['Draft role'] }) }),
        beforeRender: () => {
          server.use(
            http.delete('*/api/resume/draft', () =>
              resumeError(500, 'INTERNAL_SERVER_ERROR', 'The draft could not be cleared.'),
            ),
          )
        },
      })
      const user = userEvent.setup()

      await within(section).findByLabelText(FIELD_LABELS.roles, undefined, LOAD_WAIT)
      await user.click(within(section).getByRole('button', { name: SAVE }))

      await waitFor(() => expect(prefs.saved).toHaveLength(1), LOAD_WAIT)
      expect(await screen.findByText(DRAFT_CLEAR_FAILED, undefined, LOAD_WAIT)).toBeInTheDocument()
      const edit = await within(section).findByRole('button', { name: EDIT }, LOAD_WAIT)
      expect(edit).toBeInTheDocument()
      expect(within(section).queryByLabelText(FIELD_LABELS.roles)).not.toBeInTheDocument()
      expect(within(section).queryByText(DRAFT_NOTICE_TITLE)).not.toBeInTheDocument()
      expect(within(section).getByText('Draft role')).toBeInTheDocument()
      expect(resumeServer.state.resume?.draft).not.toBeNull()

      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(within(section).queryByLabelText(FIELD_LABELS.roles)).not.toBeInTheDocument()
    })

    it('does not overwrite typing when a draft arrives, and opens it only from Review draft', async () => {
      const user = startClock()
      const { resumeServer, section } = await openProfile({ resume: makeResume({ status: 'QUEUED' }) })

      const roles = await within(section).findByLabelText(FIELD_LABELS.roles, undefined, LOAD_WAIT)
      await user.type(roles, 'My own role')

      resumeServer.state.resume = makeResume({
        status: 'READY',
        draft: makeResumeDraft({ roles: ['Draft role'], experienceYears: 0 }),
      })
      await advance(2000)
      await within(section).findByText(REVIEW_DRAFT, undefined, LOAD_WAIT)

      expect(within(section).getByText(DRAFT_WAITING_TITLE)).toBeInTheDocument()
      expect(within(section).getByLabelText(FIELD_LABELS.roles)).toHaveValue('My own role')
      expect(within(section).queryByText(DRAFT_NOTICE_TITLE)).not.toBeInTheDocument()

      await user.click(within(section).getByRole('button', { name: REVIEW_DRAFT }))
      const rolesAfter = await within(section).findByLabelText(FIELD_LABELS.roles, undefined, LOAD_WAIT)
      expect(rolesAfter).toHaveFocus()
      expect(within(section).getByRole('list', { name: ROLES_LIST_LABEL })).toHaveTextContent('Draft role')
      expect(within(section).getByLabelText(FIELD_LABELS.experienceYears)).toHaveValue('0')
      expect(within(section).getByText(DRAFT_NOTICE_TITLE)).toBeInTheDocument()
    })

    it('opens a draft by itself after an edit was cancelled', async () => {
      const user = startClock()
      const { resumeServer, section } = await openProfile({
        preferences: makeJobPreferences(),
        resume: makeResume({ status: 'QUEUED' }),
      })
      await user.click(within(section).getByRole('button', { name: EDIT }))
      await user.type(await within(section).findByLabelText(FIELD_LABELS.summary, undefined, LOAD_WAIT), 'x')
      await user.click(within(section).getByRole('button', { name: CANCEL }))

      resumeServer.state.resume = makeResume({ status: 'READY', draft: makeResumeDraft({ roles: ['Draft role'] }) })
      await advance(2000)

      expect(await within(section).findByText(DRAFT_NOTICE_TITLE, undefined, LOAD_WAIT)).toBeInTheDocument()
      expect(within(section).getByRole('list', { name: ROLES_LIST_LABEL })).toHaveTextContent('Draft role')
    })

    it('leaves focus in another field when a draft opens by itself', async () => {
      const user = startClock()
      const { resumeServer, section } = await openProfile({ aiKey: null, resume: makeResume({ status: 'QUEUED' }) })
      const keyField = await screen.findByLabelText(KEY_LABEL, undefined, LOAD_WAIT)
      await user.type(keyField, 'half-typed')

      resumeServer.state.resume = makeResume({ status: 'READY', draft: makeResumeDraft() })
      await advance(2000)

      expect(await within(section).findByText(DRAFT_NOTICE_TITLE, undefined, LOAD_WAIT)).toBeInTheDocument()
      expect(keyField).toHaveFocus()
    })

    it('does not overwrite edits in the saved preferences form when a draft arrives', async () => {
      const user = startClock()
      const preferences = makeJobPreferences()
      const { resumeServer, section } = await openProfile({
        preferences,
        resume: makeResume({ status: 'QUEUED' }),
      })

      await user.click(within(section).getByRole('button', { name: EDIT }))
      const summary = await within(section).findByLabelText(FIELD_LABELS.summary, undefined, LOAD_WAIT)
      await user.clear(summary)
      await user.type(summary, 'My changed summary')

      resumeServer.state.resume = makeResume({
        status: 'READY',
        draft: makeResumeDraft({ roles: ['Draft role'], summary: 'Draft summary', experienceYears: 0 }),
      })
      await advance(2000)
      await within(section).findByText(REVIEW_DRAFT, undefined, LOAD_WAIT)

      expect(within(section).getByLabelText(FIELD_LABELS.summary)).toHaveValue('My changed summary')
      expect(within(section).queryByText(DRAFT_NOTICE_TITLE)).not.toBeInTheDocument()

      await user.click(within(section).getByRole('button', { name: REVIEW_DRAFT }))
      const roles = await within(section).findByLabelText(FIELD_LABELS.roles, undefined, LOAD_WAIT)
      expect(roles).toHaveFocus()
      expect(within(section).getByLabelText(FIELD_LABELS.summary)).toHaveValue('Draft summary')
      expect(within(section).getByRole('list', { name: ROLES_LIST_LABEL })).toHaveTextContent('Draft role')
    })
  })

  describe('accessibility', () => {
    it('has no violations with the picker before upload', async () => {
      const { section } = await openProfile()
      await within(section).findByLabelText(FILE_LABEL, undefined, LOAD_WAIT)

      await expectNoAxeViolations()
    }, SLOW)

    it('has no violations without a key', async () => {
      const { section } = await openProfile({ aiKey: null })
      await within(section).findByText(KEY_NEEDED_TITLE, undefined, LOAD_WAIT)

      await expectNoAxeViolations()
    }, SLOW)

    it('has no violations while reading', async () => {
      const { section } = await openProfile({ resume: makeResume({ status: 'PROCESSING' }) })
      await within(section).findByText(READING_TITLE, undefined, LOAD_WAIT)

      await expectNoAxeViolations()
    }, SLOW)

    it('has no violations after a failed read', async () => {
      const { section } = await openProfile({ resume: makeResumeFailure('NOTHING_FOUND') })
      await within(section).findByText(failureMessage('NOTHING_FOUND'), undefined, LOAD_WAIT)

      await expectNoAxeViolations()
    }, SLOW)

    it('has no violations with a stored resume', async () => {
      const { section } = await openProfile({ resume: makeResume() })
      await within(section).findByText(uploadedOn('21 Dec 2026'), undefined, LOAD_WAIT)

      await expectNoAxeViolations()
    }, SLOW)

    it('has no violations with the draft form open', async () => {
      const { section } = await openProfile({
        preferences: makeJobPreferences(),
        resume: makeResume({ status: 'READY', draft: makeResumeDraft() }),
      })
      await within(section).findByText(DRAFT_NOTICE_TITLE, undefined, LOAD_WAIT)

      await expectNoAxeViolations()
    }, SLOW)
  })
})

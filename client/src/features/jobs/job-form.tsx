import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, type ReactNode } from 'react'
import { Controller, useForm, useWatch, type FieldErrors } from 'react-hook-form'
import { TagInput } from '@/components/shared/tag-input'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { CommunityPicker } from '@/features/jobs/community-picker'
import { JobFormField } from '@/features/jobs/job-form-field'
import {
  characterCounter,
  CLEAR_DATE,
  DEPARTMENT_NOT_STATED,
  EMAIL_DUPLICATE,
  emailTooLong,
  FIELD_HELP,
  FIELD_LABELS,
  HR_EMAILS_LIST_LABEL,
  HR_PHONES_LIST_LABEL,
  PHONE_DUPLICATE,
  phoneTooLong,
  SECTION_ABOUT,
  SKILLS_LIST_LABEL,
  SECTION_BASICS,
  SECTION_DETAILS,
  SKILL_DUPLICATE,
  skillTooLong,
  tooManyEmails,
  tooManyPhones,
  tooManySkills,
  VISIBILITY_COMMUNITY_HELP,
  VISIBILITY_COMMUNITY_LABEL,
  VISIBILITY_PRIVATE_HELP,
  VISIBILITY_PRIVATE_LABEL,
  VISIBILITY_PUBLIC_HELP,
  VISIBILITY_PUBLIC_LABEL,
} from '@/features/jobs/job-form-copy'
import { mapServerErrors } from '@/features/jobs/job-form-errors'
import { contactPhoneDigits, jobFormSchema, type JobFormInput, type JobFormValues } from '@/features/jobs/job-form-schema'
import { JOB_DEPARTMENT_CODES } from '@/features/jobs/job-departments'
import { JOB_LIMITS } from '@/features/jobs/job-limits'
import { JOB_DEPARTMENT_LABELS } from '@/features/jobs/jobs-copy'
import type { Job } from '@/features/jobs/job-schemas'

const NOT_SHARED: Job['communities'] = []

interface JobFormProps {
  initialValues: JobFormValues
  submitLabel: string
  submittingLabel: string
  /**
   * Saves the checked values. A `VALIDATION_ERROR` it throws is shown next to the fields it names; any other failure
   * is the caller's to report (the mutation shows a toast), so the typed text stays.
   */
  onSubmit: (values: JobFormValues) => Promise<unknown>
  /** Asked after the values pass validation and before `onSubmit`; answering false cancels the save. */
  confirmBeforeSubmit?: (values: JobFormValues) => Promise<boolean>
  /** Tells the page whether there are unsaved edits, so leaving it can ask first. */
  onDirtyChange?: (dirty: boolean) => void
  /** Editing: the save button stays disabled until something changes. */
  requireChanges?: boolean
  /** Editing: the communities the job is in now. */
  sharedIn?: Job['communities']
  /** For a LIMITED LinkedIn post: only Private can be chosen, with `visibilityNotice` explaining why. */
  privateOnly?: boolean
  /** A sentence about who can see a post, shown above the visibility choices. */
  visibilityNotice?: string | null
  /** Replaces the help text under Original posting, e.g. when the post had no link. */
  sourceUrlHelp?: string
  /** Buttons next to the save button, for example a link back to the list. */
  actions?: ReactNode
}

/** The first message of a list field: the list's own, or the one of the first item that is wrong. */
function listMessage(error: FieldErrors<JobFormInput>['skills']): string | undefined {
  if (!error) return undefined
  if (error.message) return error.message
  if (error.root?.message) return error.root.message
  const items: unknown = error
  if (!Array.isArray(items)) return undefined
  for (const item of items as unknown[]) {
    const itemMessage = typeof item === 'object' && item !== null && 'message' in item ? item.message : undefined
    if (typeof itemMessage === 'string') return itemMessage
  }
  return undefined
}

type TextField = Exclude<keyof JobFormInput, 'skills' | 'contactEmails' | 'contactPhones' | 'visibility' | 'communityIds'>

/**
 * The form for a job: every field of docs/API.md "Jobs", with the server's limits. Used to edit a job (Stage 7) and to
 * review a new one (Stage 8). The server stays the authority: its per-field messages are shown next to the fields.
 */
export function JobForm({
  initialValues,
  submitLabel,
  submittingLabel,
  onSubmit,
  confirmBeforeSubmit,
  onDirtyChange,
  requireChanges = false,
  sharedIn = NOT_SHARED,
  privateOnly = false,
  visibilityNotice = null,
  sourceUrlHelp,
  actions,
}: JobFormProps) {
  const visibilityOptions = privateOnly
    ? ([{ value: 'PRIVATE', label: VISIBILITY_PRIVATE_LABEL, help: VISIBILITY_PRIVATE_HELP }] as const)
    : ([
        { value: 'PUBLIC', label: VISIBILITY_PUBLIC_LABEL, help: VISIBILITY_PUBLIC_HELP },
        { value: 'PRIVATE', label: VISIBILITY_PRIVATE_LABEL, help: VISIBILITY_PRIVATE_HELP },
        { value: 'COMMUNITY', label: VISIBILITY_COMMUNITY_LABEL, help: VISIBILITY_COMMUNITY_HELP },
      ] as const)
  const form = useForm<JobFormInput, unknown, JobFormValues>({
    resolver: zodResolver(jobFormSchema),
    defaultValues: initialValues,
  })
  const { register, handleSubmit, reset, setError, setValue, control, formState } = form
  const { errors, isDirty, isSubmitting } = formState

  // A newer copy of the job (after a save, or a reload) becomes the new starting point; what is being typed stays.
  const initialKey = JSON.stringify(initialValues)
  useEffect(() => {
    reset(JSON.parse(initialKey) as JobFormValues, { keepDirtyValues: true })
  }, [initialKey, reset])
  useEffect(() => onDirtyChange?.(isDirty), [isDirty, onDirtyChange])
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange])

  const description = useWatch({ control, name: 'description' }) ?? ''
  const closingDate = useWatch({ control, name: 'closingDate' }) ?? ''
  const skills = useWatch({ control, name: 'skills' }) ?? []
  const visibility = useWatch({ control, name: 'visibility' })

  const submit = handleSubmit(async (values) => {
    if (confirmBeforeSubmit && !(await confirmBeforeSubmit(values))) return
    try {
      await onSubmit(values)
    } catch (error) {
      const mapped = mapServerErrors(error)
      if (!mapped) return
      for (const { field, message } of mapped.fields) setError(field, { message })
      if (mapped.other.length > 0) setError('root', { message: mapped.other.join(' ') })
    }
  })

  /** The props every plain text control shares: its value, and the error and help line it is tied to. */
  const text = (field: TextField) => ({
    ...register(field),
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': `job-${field}-help`,
  })
  const message = (field: TextField) => errors[field]?.message

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex max-w-2xl flex-col gap-8">
      <section aria-labelledby="job-section-basics" className="flex flex-col gap-5">
        <h2 id="job-section-basics" className="text-lg font-semibold">
          {SECTION_BASICS}
        </h2>
        <JobFormField id="job-title" label={FIELD_LABELS.title} required error={message('title')}>
          <Input id="job-title" autoComplete="off" {...text('title')} />
        </JobFormField>
        <JobFormField id="job-company" label={FIELD_LABELS.company} required error={message('company')}>
          <Input id="job-company" autoComplete="off" {...text('company')} />
        </JobFormField>
        <JobFormField id="job-sourceUrl" label={FIELD_LABELS.sourceUrl} required help={sourceUrlHelp ?? FIELD_HELP.sourceUrl} error={message('sourceUrl')}>
          <Input id="job-sourceUrl" type="url" inputMode="url" autoComplete="off" {...text('sourceUrl')} />
        </JobFormField>
        <JobFormField id="job-applicationUrl" label={FIELD_LABELS.applicationUrl} help={FIELD_HELP.applicationUrl} error={message('applicationUrl')}>
          <Input id="job-applicationUrl" type="url" inputMode="url" autoComplete="off" {...text('applicationUrl')} />
        </JobFormField>
      </section>

      <section aria-labelledby="job-section-details" className="flex flex-col gap-5">
        <h2 id="job-section-details" className="text-lg font-semibold">
          {SECTION_DETAILS}
        </h2>
        <div className="grid gap-5 sm:grid-cols-2">
          <JobFormField id="job-location" label={FIELD_LABELS.location} error={message('location')}>
            <Input id="job-location" autoComplete="off" {...text('location')} />
          </JobFormField>
          <JobFormField id="job-employmentType" label={FIELD_LABELS.employmentType} help={FIELD_HELP.employmentType} error={message('employmentType')}>
            <Input id="job-employmentType" autoComplete="off" {...text('employmentType')} />
          </JobFormField>
          <JobFormField id="job-department" label={FIELD_LABELS.department} error={message('department')}>
            <select
              id="job-department"
              {...text('department')}
              className="h-8 w-full min-w-0 rounded-lg border border-input bg-background px-2.5 py-1 text-base transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30"
            >
              <option value="">{DEPARTMENT_NOT_STATED}</option>
              {JOB_DEPARTMENT_CODES.map((code) => (
                <option key={code} value={code}>
                  {JOB_DEPARTMENT_LABELS[code]}
                </option>
              ))}
            </select>
          </JobFormField>
          <JobFormField id="job-experience" label={FIELD_LABELS.experience} error={message('experience')}>
            <Input id="job-experience" autoComplete="off" {...text('experience')} />
          </JobFormField>
          <JobFormField id="job-salary" label={FIELD_LABELS.salary} error={message('salary')}>
            <Input id="job-salary" autoComplete="off" {...text('salary')} />
          </JobFormField>
          <JobFormField id="job-internshipDuration" label={FIELD_LABELS.internshipDuration} help={FIELD_HELP.internshipDuration} error={message('internshipDuration')}>
            <Input id="job-internshipDuration" autoComplete="off" {...text('internshipDuration')} />
          </JobFormField>
          <JobFormField id="job-closingDate" label={FIELD_LABELS.closingDate} help={FIELD_HELP.closingDate} error={message('closingDate')}>
            <div className="flex items-center gap-2">
              <Input id="job-closingDate" type="date" className="max-w-48" {...text('closingDate')} />
              {closingDate !== '' && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setValue('closingDate', '', { shouldDirty: true, shouldValidate: true })}>
                  {CLEAR_DATE}
                </Button>
              )}
            </div>
          </JobFormField>
        </div>
      </section>

      <section aria-labelledby="job-section-about" className="flex flex-col gap-5">
        <h2 id="job-section-about" className="text-lg font-semibold">
          {SECTION_ABOUT}
        </h2>
        <JobFormField
          id="job-skills"
          label={FIELD_LABELS.skills}
          help={FIELD_HELP.skills}
          error={listMessage(errors.skills)}
          aside={<p className="shrink-0 text-muted-foreground tabular-nums">{characterCounter(skills.length, JOB_LIMITS.skills)}</p>}
        >
          <Controller
            control={control}
            name="skills"
            render={({ field }) => (
              <TagInput
                id="job-skills"
                listLabel={SKILLS_LIST_LABEL}
                values={field.value}
                onChange={field.onChange}
                maxItems={JOB_LIMITS.skills}
                maxLength={JOB_LIMITS.skill}
                messages={{ duplicate: SKILL_DUPLICATE, tooLong: skillTooLong, tooMany: tooManySkills }}
                invalid={Boolean(errors.skills)}
                describedBy="job-skills-help"
              />
            )}
          />
        </JobFormField>
        <JobFormField
          id="job-description"
          label={FIELD_LABELS.description}
          help={FIELD_HELP.description}
          error={message('description')}
          aside={
            <p className={description.length > JOB_LIMITS.description ? 'shrink-0 text-destructive tabular-nums' : 'shrink-0 text-muted-foreground tabular-nums'}>
              {characterCounter(description.length, JOB_LIMITS.description)}
            </p>
          }
        >
          <Textarea id="job-description" rows={10} {...text('description')} />
        </JobFormField>
        <JobFormField
          id="job-contactEmails"
          label={FIELD_LABELS.contactEmails}
          help={FIELD_HELP.contactEmails}
          error={listMessage(errors.contactEmails)}
        >
          <Controller
            control={control}
            name="contactEmails"
            render={({ field }) => (
              <TagInput
                id="job-contactEmails"
                listLabel={HR_EMAILS_LIST_LABEL}
                values={field.value}
                onChange={field.onChange}
                maxItems={JOB_LIMITS.contactEmails}
                maxLength={JOB_LIMITS.contactEmail}
                messages={{ duplicate: EMAIL_DUPLICATE, tooLong: emailTooLong, tooMany: tooManyEmails }}
                invalid={Boolean(errors.contactEmails)}
                describedBy="job-contactEmails-help"
              />
            )}
          />
        </JobFormField>
        <JobFormField
          id="job-contactPhones"
          label={FIELD_LABELS.contactPhones}
          help={FIELD_HELP.contactPhones}
          error={listMessage(errors.contactPhones)}
        >
          <Controller
            control={control}
            name="contactPhones"
            render={({ field }) => (
              <TagInput
                id="job-contactPhones"
                listLabel={HR_PHONES_LIST_LABEL}
                values={field.value}
                onChange={field.onChange}
                duplicateKey={contactPhoneDigits}
                maxItems={JOB_LIMITS.contactPhones}
                maxLength={JOB_LIMITS.contactPhone}
                messages={{ duplicate: PHONE_DUPLICATE, tooLong: phoneTooLong, tooMany: tooManyPhones }}
                invalid={Boolean(errors.contactPhones)}
                describedBy="job-contactPhones-help"
              />
            )}
          />
        </JobFormField>
      </section>

      <fieldset className="flex flex-col gap-3" aria-describedby={errors.visibility ? 'job-visibility-error' : undefined}>
        <legend className="pb-1 text-lg font-semibold">{FIELD_LABELS.visibility}</legend>
        {visibilityNotice && <p className="text-sm text-muted-foreground">{visibilityNotice}</p>}
        {visibilityOptions.map((option) => (
          <label
            key={option.value}
            className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-card px-4 py-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50"
          >
            <input type="radio" value={option.value} className="mt-1 size-4 shrink-0 accent-primary max-lg:size-6" {...register('visibility')} />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">{option.label}</span>
              <span className="text-sm text-muted-foreground">{option.help}</span>
            </span>
          </label>
        ))}
        {errors.visibility?.message && (
          <p id="job-visibility-error" className="text-sm text-destructive">
            {errors.visibility.message}
          </p>
        )}
        {visibility === 'COMMUNITY' && (
          <Controller
            control={control}
            name="communityIds"
            render={({ field }) => (
              <CommunityPicker value={field.value} onChange={field.onChange} sharedIn={sharedIn} error={errors.communityIds?.message} />
            )}
          />
        )}
      </fieldset>

      {errors.root?.message && (
        <p role="alert" className="text-sm text-destructive">
          {errors.root.message}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={isSubmitting || (requireChanges && !isDirty)}>
          {isSubmitting ? submittingLabel : submitLabel}
        </Button>
        {actions}
      </div>
    </form>
  )
}

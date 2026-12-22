import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { TagInput } from '@/components/shared/tag-input'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { JOB_TYPES } from '@/features/job-preferences/job-preferences-api'
import {
  CANCEL,
  characterCounter,
  FIELD_HELP,
  FIELD_LABELS,
  JOB_TYPE_LABELS,
  LOCATIONS_LIST_LABEL,
  ROLES_LIST_LABEL,
  SAVE,
  SAVING,
  SKILLS_LIST_LABEL,
} from '@/features/job-preferences/job-preferences-copy'
import { JOB_PREFERENCES_FIELD_IDS } from '@/features/job-preferences/job-preferences-ids'
import { JOB_PREFERENCES_LIMITS } from '@/features/job-preferences/job-preferences-limits'
import {
  emptyJobPreferencesFormValues,
  jobPreferencesFormSchema,
  TAG_MESSAGES,
  toJobPreferencesFormValues,
  toJobPreferencesInput,
  type JobPreferencesFormInput,
  type JobPreferencesFormValues,
} from '@/features/job-preferences/job-preferences-schema'
import { useSaveJobPreferences } from '@/features/job-preferences/use-job-preferences'
import { JobFormField } from '@/features/jobs/job-form-field'
import { describeError } from '@/lib/describe-error'
import { isApiError } from '@/services/api-error'

const FIELDS = ['roles', 'skills', 'experienceYears', 'summary', 'locations', 'jobTypes'] as const
type PreferencesField = (typeof FIELDS)[number]

function mapServerErrors(error: unknown): { fields: { field: PreferencesField; message: string }[]; other: string[] } | null {
  if (!isApiError(error) || error.code !== 'VALIDATION_ERROR') return null
  const fields: { field: PreferencesField; message: string }[] = []
  const other: string[] = []
  const details: unknown[] = Array.isArray(error.details) ? error.details : []

  for (const detail of details) {
    if (typeof detail !== 'object' || detail === null) continue
    const { path, message } = detail as { path?: unknown; message?: unknown }
    if (typeof message !== 'string') continue
    const head = typeof path === 'string' ? path.split('.')[0] : undefined
    const field = FIELDS.find((name) => name === head)
    if (field) fields.push({ field, message })
    else other.push(message)
  }
  if (fields.length === 0 && other.length === 0) other.push(error.message)
  return { fields, other }
}

/** The first error message of a tag list: the list's own, or the one of the first tag that is wrong. */
function listMessage(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined
  const { message, root } = error as { message?: unknown; root?: { message?: unknown } }
  if (typeof message === 'string') return message
  if (typeof root?.message === 'string') return root.message
  if (!Array.isArray(error)) return undefined
  for (const item of error as unknown[]) {
    if (typeof item === 'object' && item !== null && 'message' in item) {
      const itemMessage = (item as { message?: unknown }).message
      if (typeof itemMessage === 'string') return itemMessage
    }
  }
  return undefined
}

function startingValues(initialValues?: Partial<JobPreferencesFormValues>): JobPreferencesFormValues {
  const empty = emptyJobPreferencesFormValues()
  if (!initialValues) return empty
  return {
    roles: [...(initialValues.roles ?? empty.roles)],
    skills: [...(initialValues.skills ?? empty.skills)],
    experienceYears: initialValues.experienceYears ?? empty.experienceYears,
    summary: initialValues.summary ?? empty.summary,
    locations: [...(initialValues.locations ?? empty.locations)],
    jobTypes: [...(initialValues.jobTypes ?? empty.jobTypes)],
  }
}

export interface JobPreferencesFormProps {
  /** Starting values, for editing saved preferences or a draft made later. */
  initialValues?: Partial<JobPreferencesFormValues>
  /** Called after the server saved the preferences. */
  onSaved?: () => void
  /** Called when the person cancels, when there is something to go back to. */
  onCancel?: () => void
  /** The label of the cancel button, for example "Discard draft". */
  cancelLabel?: string
  /** Called when the person changes anything in the form, so a draft arriving meanwhile does not overwrite it. */
  onUserEdit?: () => void
}

/** The form for the work the person wants. The server stays the authority: its field messages sit next to the fields. */
export function JobPreferencesForm({
  initialValues,
  onSaved,
  onCancel,
  cancelLabel = CANCEL,
  onUserEdit,
}: JobPreferencesFormProps) {
  const ids = JOB_PREFERENCES_FIELD_IDS
  const save = useSaveJobPreferences()
  const { register, handleSubmit, reset, setError, clearErrors, trigger, control, formState } = useForm<
    JobPreferencesFormInput,
    unknown,
    JobPreferencesFormValues
  >({
    resolver: zodResolver(jobPreferencesFormSchema),
    defaultValues: startingValues(initialValues),
  })
  const { errors, isSubmitting } = formState
  const busy = save.isPending || isSubmitting

  const initialKey = JSON.stringify(startingValues(initialValues))
  useEffect(() => {
    reset(JSON.parse(initialKey) as JobPreferencesFormValues, { keepDirtyValues: true })
  }, [initialKey, reset])

  const summary = useWatch({ control, name: 'summary' }) ?? ''

  const submit = handleSubmit(async (values) => {
    clearErrors()
    try {
      const state = await save.mutateAsync(toJobPreferencesInput(values))
      reset(toJobPreferencesFormValues(state.preferences))
      onSaved?.()
    } catch (error) {
      const mapped = mapServerErrors(error)
      if (!mapped) {
        setError('root', { message: describeError(error) })
        return
      }
      for (const { field, message } of mapped.fields) setError(field, { message })
      if (mapped.other.length > 0) setError('root', { message: mapped.other.join(' ') })
    }
  })

  const text = (field: 'experienceYears' | 'summary') => ({
    ...register(field),
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': `${ids[field]}-help`,
  })

  return (
    <form
      onSubmit={(event) => void submit(event)}
      onChange={() => onUserEdit?.()}
      onClick={() => onUserEdit?.()}
      noValidate
      className="flex flex-col gap-5"
    >
      <JobFormField
        id={ids.roles}
        label={FIELD_LABELS.roles}
        help={FIELD_HELP.roles}
        error={listMessage(errors.roles)}
      >
        <Controller
          control={control}
          name="roles"
          render={({ field }) => (
            <TagInput
              id={ids.roles}
              listLabel={ROLES_LIST_LABEL}
              values={field.value}
              onChange={field.onChange}
              maxItems={JOB_PREFERENCES_LIMITS.roles}
              maxLength={JOB_PREFERENCES_LIMITS.role}
              messages={TAG_MESSAGES.roles}
              invalid={Boolean(errors.roles)}
              describedBy={`${ids.roles}-help`}
            />
          )}
        />
      </JobFormField>

      <JobFormField
        id={ids.skills}
        label={FIELD_LABELS.skills}
        help={FIELD_HELP.skills}
        error={listMessage(errors.skills)}
      >
        <Controller
          control={control}
          name="skills"
          render={({ field }) => (
            <TagInput
              id={ids.skills}
              listLabel={SKILLS_LIST_LABEL}
              values={field.value}
              onChange={(skills) => {
                field.onChange(skills)
                // "At least one role or skill" is shown on Roles, and a skill settles it too.
                if (errors.roles) void trigger('roles')
              }}
              maxItems={JOB_PREFERENCES_LIMITS.skills}
              maxLength={JOB_PREFERENCES_LIMITS.skill}
              messages={TAG_MESSAGES.skills}
              invalid={Boolean(errors.skills)}
              describedBy={`${ids.skills}-help`}
            />
          )}
        />
      </JobFormField>

      <JobFormField
        id={ids.experienceYears}
        label={FIELD_LABELS.experienceYears}
        help={FIELD_HELP.experienceYears}
        error={errors.experienceYears?.message}
      >
        <Input
          id={ids.experienceYears}
          // Not type="number": a browser reports unfinished input such as "1.2.3" as empty, which would save "no years".
          type="text"
          inputMode="decimal"
          autoComplete="off"
          {...text('experienceYears')}
        />
      </JobFormField>

      <JobFormField
        id={ids.summary}
        label={FIELD_LABELS.summary}
        help={FIELD_HELP.summary}
        error={errors.summary?.message}
        aside={
          <p className={summary.length > JOB_PREFERENCES_LIMITS.summary ? 'shrink-0 text-destructive tabular-nums' : 'shrink-0 text-muted-foreground tabular-nums'}>
            {characterCounter(summary.length, JOB_PREFERENCES_LIMITS.summary)}
          </p>
        }
      >
        <Textarea id={ids.summary} rows={6} {...text('summary')} />
      </JobFormField>

      <JobFormField
        id={ids.locations}
        label={FIELD_LABELS.locations}
        help={FIELD_HELP.locations}
        error={listMessage(errors.locations)}
      >
        <Controller
          control={control}
          name="locations"
          render={({ field }) => (
            <TagInput
              id={ids.locations}
              listLabel={LOCATIONS_LIST_LABEL}
              values={field.value}
              onChange={field.onChange}
              maxItems={JOB_PREFERENCES_LIMITS.locations}
              maxLength={JOB_PREFERENCES_LIMITS.location}
              messages={TAG_MESSAGES.locations}
              invalid={Boolean(errors.locations)}
              describedBy={`${ids.locations}-help`}
            />
          )}
        />
      </JobFormField>

      <Controller
        control={control}
        name="jobTypes"
        render={({ field }) => {
          const message = errors.jobTypes?.message
          const errorId = `${ids.jobTypes}-error`
          return (
            <fieldset className="flex flex-col gap-2" aria-describedby={message ? errorId : undefined}>
              <legend className="text-sm font-medium leading-none">{FIELD_LABELS.jobTypes}</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {JOB_TYPES.map((jobType) => (
                  <label key={jobType} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name={field.name}
                      checked={field.value.includes(jobType)}
                      onChange={(event) =>
                        field.onChange(
                          event.target.checked
                            ? [...field.value, jobType]
                            : field.value.filter((value) => value !== jobType),
                        )
                      }
                      onBlur={field.onBlur}
                      className="size-4 shrink-0 accent-primary max-lg:size-6"
                    />
                    <span>{JOB_TYPE_LABELS[jobType]}</span>
                  </label>
                ))}
              </div>
              {message && (
                <p id={errorId} className="text-sm text-destructive">
                  {message}
                </p>
              )}
            </fieldset>
          )
        }}
      />

      {errors.root?.message && (
        <p role="alert" className="text-sm text-destructive">
          {errors.root.message}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? SAVING : SAVE}
        </Button>
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={(event) => {
              // Leaving the form is not an edit, so the form's own click handler must not hear of it.
              event.stopPropagation()
              onCancel()
            }}
          >
            {cancelLabel}
          </Button>
        )}
      </div>
    </form>
  )
}

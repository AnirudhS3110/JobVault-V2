import {
  CHECK_PUBLIC_NOTE,
  LIMITED_POST_NOTE,
} from '@/features/extraction/extraction-copy'
import type { ExtractionTask } from '@/features/extraction/extraction-schemas'
import { FIELD_LABELS } from '@/features/jobs/job-form-copy'
import type { JobFormValues } from '@/features/jobs/job-form-schema'
import { dedupeSkills, emptyJobFormValues } from '@/features/jobs/job-form-values'
import { toDateInputValue } from '@/lib/calendar-date'

/** True when the task came from the browser extension. */
export function isExtensionTask(task: Pick<ExtractionTask, 'origin'>): boolean {
  return task.origin === 'EXTENSION'
}

/** True when LinkedIn says the post is visible only to connections or a group. */
export function limitedToPrivate(task: Pick<ExtractionTask, 'origin' | 'audience'>): boolean {
  return task.origin === 'EXTENSION' && task.audience === 'LIMITED'
}

/** True when the task has no link and the review form must ask for one. */
export function needsLink(task: Pick<ExtractionTask, 'sourceUrl'>): boolean {
  return task.sourceUrl === null
}

/** The sentence about who can see an extension post, or null. */
export function audienceNotice(
  task: Pick<ExtractionTask, 'origin' | 'audience' | 'captured'> | undefined,
): string | null {
  if (!task || task.origin !== 'EXTENSION') return null
  if (task.audience === 'LIMITED') return LIMITED_POST_NOTE
  if (task.audience === 'UNKNOWN' && task.captured?.kind === 'POST') return CHECK_PUBLIC_NOTE
  return null
}

/** Applies the LIMITED rule after any community choice, so only Private is chosen and no community is sent. */
export function withTaskAudience(values: JobFormValues, task: ExtractionTask | undefined): JobFormValues {
  if (!task || !limitedToPrivate(task)) return values
  return { ...values, visibility: 'PRIVATE', communityIds: [] }
}

/**
 * The review form's starting values from a finished task. What the page did not state stays empty (nothing is
 * guessed) and the visibility stays unchosen, because confirming needs an explicit choice.
 */
export function draftToFormValues(task: ExtractionTask): JobFormValues {
  const data = task.extractedData
  const values = emptyJobFormValues()
  values.sourceUrl = task.sourceUrl ?? data?.applicationUrl ?? ''
  if (task.origin === 'EXTENSION' && task.audience === 'LIMITED') {
    values.visibility = 'PRIVATE'
  }
  if (!data) return values
  return withTaskAudience(
    {
      ...values,
      title: data.title ?? '',
      company: data.company ?? '',
      department: data.department ?? '',
      applicationUrl: data.applicationUrl ?? '',
      location: data.location ?? '',
      employmentType: data.employmentType ?? '',
      experience: data.experience ?? '',
      salary: data.salary ?? '',
      internshipDuration: data.internshipDuration ?? '',
      closingDate: toDateInputValue(data.closingDate),
      skills: dedupeSkills((data.skills ?? []).map((skill) => skill.trim()).filter((skill) => skill !== '')),
      description: data.description ?? '',
      contactEmails: [...(data.contactEmails ?? [])],
      contactPhones: [...(data.contactPhones ?? [])],
    },
    task,
  )
}

/** The manual form's starting values for a failed extension task: what the extension read, before any page. */
export function capturedToFormValues(task: ExtractionTask): JobFormValues {
  const values = emptyJobFormValues()
  values.sourceUrl = task.sourceUrl ?? ''
  const post = task.captured
  if (post) {
    values.title = post.title ?? ''
    values.company = post.company ?? ''
    values.location = post.location ?? ''
    values.description = post.text
  }
  return withTaskAudience(values, task)
}

/** The labels of the required fields the page did not state, for the note above the review form. */
export function missingRequiredLabels(task: ExtractionTask): string[] {
  const values = draftToFormValues(task)
  const missing: string[] = []
  if (values.title.trim() === '') missing.push(FIELD_LABELS.title)
  if (values.company.trim() === '') missing.push(FIELD_LABELS.company)
  return missing
}

/** True when an AI service helped fill in the draft. */
export function usedAi(task: ExtractionTask): boolean {
  return task.extractedData?.usedAi === true
}

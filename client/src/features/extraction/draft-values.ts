import { FIELD_LABELS } from '@/features/jobs/job-form-copy'
import type { JobFormValues } from '@/features/jobs/job-form-schema'
import { dedupeSkills, emptyJobFormValues } from '@/features/jobs/job-form-values'
import type { ExtractionTask } from '@/features/extraction/extraction-schemas'
import { toDateInputValue } from '@/lib/calendar-date'

/**
 * The review form's starting values from a finished task. What the page did not state stays empty (nothing is
 * guessed) and the visibility stays unchosen, because confirming needs an explicit choice.
 */
export function draftToFormValues(task: ExtractionTask): JobFormValues {
  const data = task.extractedData
  const values = emptyJobFormValues()
  values.sourceUrl = task.sourceUrl
  if (!data) return values
  return {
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
  }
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

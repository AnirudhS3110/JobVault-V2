import type { JobFormField } from '@/features/jobs/job-form-schema'
import { isApiError } from '@/services/api-error'

const FIELDS: readonly JobFormField[] = [
  'title',
  'company',
  'department',
  'sourceUrl',
  'applicationUrl',
  'location',
  'employmentType',
  'experience',
  'salary',
  'internshipDuration',
  'closingDate',
  'skills',
  'description',
  'contactEmails',
  'contactPhones',
  'visibility',
  'communityIds',
]

export interface ServerFieldError {
  field: JobFormField
  message: string
}

/**
 * Puts the server's per-field messages (`VALIDATION_ERROR` with `details: [{ path, message }]`, docs/API.md section 1)
 * next to the fields they are about. Paths are dotted, so `skills.3` belongs to the skills field. Anything that
 * names no field of the form comes back in `other`, for the form to show as one message.
 */
export function mapServerErrors(error: unknown): { fields: ServerFieldError[]; other: string[] } | null {
  if (!isApiError(error) || error.code !== 'VALIDATION_ERROR') return null
  const fields: ServerFieldError[] = []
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

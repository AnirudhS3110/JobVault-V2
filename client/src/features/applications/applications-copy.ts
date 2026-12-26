// The words of the tracker, in one place so the pages and their tests cannot drift apart.
// The unit is "job" in the table; a stored record is a "tracker entry" only where it must be told apart from the job.

import type { SortDirection, SortKey } from '@/features/applications/tracker-rows'
import type { ApplicationStatus } from '@/types/application-status'
import { APPLICATION_STATUS_LABELS } from '@/types/application-status'

export const TRACKER_TITLE = 'Tracker'
export const TRACKER_DESCRIPTION = 'Follow each job from Saved to an answer. Pick a status above to narrow the list, or tick rows to change several at once.'
export const LOAD_TRACKER_ERROR_TITLE = "Couldn't load some of your jobs"
export const EMPTY_TRACKER_TITLE = 'Nothing in your tracker yet'
export const EMPTY_TRACKER_DESCRIPTION = 'Save a job from Explore and it will appear here under Saved.'
export const EXPLORE_JOBS_ACTION = 'Explore jobs'

export const showMoreJobs = (left: number) => `Show more (${left} left)`
export const LOADING_TABLE_LABEL = 'Loading your jobs'
export const jobsShown = (count: number) => `${count === 1 ? '1 job' : `${count} jobs`} shown`

// Rows
export const UNAVAILABLE_TITLE = 'Job not available'
export const changedOn = (date: string) => `Moved ${date}`
export const MOVE_MENU_LABEL = 'Change status'
export const moveMenuLabel = (title: string) => `Change status of ${title}`
export const STATUS_MENU_TITLE = 'Move to'
export const NO_TITLE_NAME = 'this job'

// The poster's side of a job (docs/API.md "Applications")
export const HIDDEN_NOTICE_TITLE = 'This job is no longer shared with you'
export const HIDDEN_NOTICE_DESCRIPTION = 'The person who posted it hid it, or it is shared in a community you are not in. It comes back here if you can see it again. Your notes, dates and status are kept.'
export const REMOVED_NOTICE_TITLE = 'Removed by the poster'
export const REMOVED_NOTICE_DESCRIPTION = 'The posting was taken down. Your notes, dates and status are kept.'
export const FAKE_NOTICE_TITLE = 'The poster marked this posting as fake or misleading'
export const FAKE_NOTICE_DESCRIPTION = 'Be careful with it. Your notes, dates and status are kept.'

// Detail sheet
export const SHEET_DESCRIPTION = 'Notes, applied date and status for this job.'
export const LOADING_DETAIL_LABEL = 'Loading this job from your tracker'
export const LOAD_DETAIL_ERROR_TITLE = "Couldn't load this job"
export const GONE_TITLE = 'This job is no longer in your tracker'
export const GONE_DESCRIPTION = 'It was removed, here or on another device.'
export const CLOSE_SHEET_TARGET = 'Back to the list'
export const VIEW_JOB = 'View job'
export const ORIGINAL_POSTING = 'Original posting'
export const STATUS_FIELD_LABEL = 'Status'
export const NOTES_LABEL = 'Notes'
export const NOTES_HELP = 'Only you can see your notes.'
export const NOTES_MAX = 5000
export const notesCounter = (length: number) => `${length} / ${NOTES_MAX}`
export const notesTooLong = `Notes can be at most ${NOTES_MAX} characters.`
export const APPLIED_DATE_LABEL = 'Date applied'
export const APPLIED_DATE_HELP = 'Filled in for you the first time you move a job to Applied.'
export const APPLIED_DATE_INVALID = 'Enter a real date.'
export const CLEAR_DATE = 'Clear date'
export const SAVE_CHANGES = 'Save changes'
export const SAVING_CHANGES = 'Saving'
export const REMOVE_ACTION = 'Remove from tracker'

// Unsaved edits
export const DISCARD_TITLE = 'Discard your changes?'
export const DISCARD_DESCRIPTION = "You have edits to the notes or the date that aren't saved."
export const DISCARD_ACTION = 'Discard changes'
export const KEEP_EDITING = 'Keep editing'

// Removing
export const REMOVE_TITLE = 'Remove this job from your tracker?'
export const REMOVE_CAN_SAVE_AGAIN = "Removing it deletes its status, notes and dates. You can save the job again from Explore, but those will be gone. This can't be undone."
export const REMOVE_CANNOT_SAVE_AGAIN =
  "Removing it deletes its status, notes and dates. You can't save this job again, because its poster has hidden or removed it. This can't be undone."

// Toasts: an action keeps the same name from button to toast
export const toastMoved = (status: ApplicationStatus) => `Moved to ${APPLICATION_STATUS_LABELS[status]}`
export const MOVE_FAILED = "Couldn't change the status"
export const MOVE_GONE = 'This job is no longer in your tracker'
export const MOVE_GONE_DESCRIPTION = 'It was removed in another tab or on another device.'
export const CHANGES_SAVED = 'Changes saved'
export const SAVE_FAILED = "Couldn't save your changes"
export const REMOVED = 'Removed from your tracker'
export const REMOVE_FAILED = "Couldn't remove this job from your tracker"

// The table: stage bar, toolbar, columns
export const STAGE_BAR_LABEL = 'Filter by status'
export const stageLabel = (status: ApplicationStatus, total: number | null) =>
  total === null ? `${APPLICATION_STATUS_LABELS[status]}: couldn't load` : `${APPLICATION_STATUS_LABELS[status]}: ${total === 1 ? '1 job' : `${total} jobs`}`
export const SEARCH_LABEL = 'Search your jobs'
export const SEARCH_PLACEHOLDER = 'Search title, company or location'
export const SELECT_ALL_LABEL = 'Select all jobs'
export const selectedCount = (count: number) => `${count} selected`
export const MANAGE_SELECTED = 'Manage selected'
export const MANAGE_STATUS = 'Status'
export const MANAGE_REMOVE_GROUP = 'Remove'
export const ADD_JOB = 'Add job'
export const TABLE_LABEL = 'Tracked jobs'
export const selectRowLabel = (title: string) => `Select ${title}`
export const NO_VALUE = '—'
export const NO_MATCHES_TITLE = 'No jobs match'
export const NO_MATCHES_DESCRIPTION = 'Try another word, or clear the search, status and website filters.'
export const CLEAR_FILTERS = 'Clear filters'
export const TABLE_NOTE = 'Search, website and sorting cover the jobs loaded so far.'

export const COLUMN_LABELS = {
  title: 'Job position',
  company: 'Company',
  salary: 'Salary',
  location: 'Location',
  status: 'Status',
  savedAt: 'Date saved',
  closingDate: 'Deadline',
  appliedAt: 'Date applied',
} as const

export const SORT_BY_LABEL = 'Sort by'
export const DEFAULT_SORT_LABEL = 'Default order'
const SORT_DIRECTION_LABELS: Record<SortKey, Record<SortDirection, string>> = {
  title: { asc: 'A–Z', desc: 'Z–A' },
  company: { asc: 'A–Z', desc: 'Z–A' },
  location: { asc: 'A–Z', desc: 'Z–A' },
  salary: { asc: 'low to high', desc: 'high to low' },
  status: { asc: 'Saved first', desc: 'Withdrawn first' },
  savedAt: { asc: 'oldest first', desc: 'newest first' },
  closingDate: { asc: 'soonest first', desc: 'latest first' },
  appliedAt: { asc: 'oldest first', desc: 'newest first' },
}
export const sortOptionLabel = (key: SortKey, direction: SortDirection) =>
  `${COLUMN_LABELS[key]} (${SORT_DIRECTION_LABELS[key][direction]})`

// Several rows at once (Manage Selected): one message for all of them
export const jobsCount =(count: number) => (count === 1 ? '1 job' : `${count} jobs`)
export const toastMovedMany = (count: number, status: ApplicationStatus) => `Moved ${jobsCount(count)} to ${APPLICATION_STATUS_LABELS[status]}`
export const toastMovedSome = (done: number, total: number, status: ApplicationStatus) =>
  `Moved ${done} of ${jobsCount(total)} to ${APPLICATION_STATUS_LABELS[status]}`
export const MOVE_SOME_FAILED_DESCRIPTION = (failed: number) =>
  `${jobsCount(failed)} could not be changed and kept ${failed === 1 ? 'its' : 'their'} old status.`
export const removeManyTitle = (count: number) => `Remove ${jobsCount(count)} from your tracker?`
export const REMOVE_MANY_DESCRIPTION =
  "Removing them deletes their statuses, notes and dates. Jobs can be saved again from Explore, but those will be gone, and a job its poster has hidden or removed can't be saved again. This can't be undone."
export const removeManyAction = (count: number) => (count === 1 ? REMOVE_ACTION : `Remove ${count} jobs`)
export const REMOVE_MANY_FAILED = "Couldn't remove these jobs from your tracker"
export const toastRemovedMany = (count: number) => `Removed ${jobsCount(count)} from your tracker`
export const toastRemovedSome = (done: number, total: number) => `Removed ${done} of ${jobsCount(total)} from your tracker`
export const REMOVE_SOME_FAILED_DESCRIPTION = (failed: number) => `${jobsCount(failed)} could not be removed and ${failed === 1 ? 'is' : 'are'} still in your tracker.`

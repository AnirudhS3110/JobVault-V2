import {
  FAKE_NOTICE_TITLE,
  HIDDEN_NOTICE_TITLE,
  REMOVED_NOTICE_TITLE,
} from '@/features/applications/applications-copy'
import type { VisibilityFilter } from '@/features/contributions/contributions-api'

// The words of My Contributions and of editing a job, in one place so the pages and their tests cannot drift apart.
// The unit is "job". What people who track a job will see is worded once, in the tracker's own copy.

export const CONTRIBUTIONS_TITLE = 'My contributions'
export const CONTRIBUTIONS_DESCRIPTION = 'Jobs you added, whoever can see them. Only you can edit or delete them.'
export const LOADING_CONTRIBUTIONS_LABEL = 'Loading your jobs'
export const LOAD_CONTRIBUTIONS_ERROR_TITLE = "Couldn't load your jobs"
export const CONTRIBUTIONS_LIST_LABEL = 'Your jobs'

export const FILTER_LABEL = 'Show'
export const FILTER_OPTIONS: readonly { value: VisibilityFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'public', label: 'Public' },
  { value: 'community', label: 'Community' },
  { value: 'private', label: 'Private' },
]

export const NONE_TITLE = "You haven't added any jobs yet"
export const NONE_DESCRIPTION = 'Jobs you add show up here, whether you share them or keep them to yourself.'
export const ADD_JOB_ACTION = 'Add a job'
/** The empty state of each filter. */
export const NONE_FILTERED: Record<Exclude<VisibilityFilter, 'all'>, { title: string; description: string }> = {
  public: { title: 'No public jobs', description: 'None of your jobs are public right now. Make one public to share it in Explore.' },
  community: { title: 'No community jobs', description: 'None of your jobs are shared in a community right now. Edit a job to share it in one.' },
  private: { title: 'No private jobs', description: 'None of your jobs are private right now.' },
}
export const NO_MATCH_TITLE = 'No jobs match your search'
export const NO_MATCH_DESCRIPTION = 'Try fewer words, or check the spelling. Search looks at title, company, place, skills and description.'
export const SHOW_ALL = 'Show all jobs'
export const CLEAR_SEARCH = 'Clear search'
export const PAGE_BEYOND_END_TITLE = 'No jobs on this page'
export const PAGE_BEYOND_END_DESCRIPTION = 'The list is shorter than this page number.'
export const FIRST_PAGE = 'Go to first page'

export function contributionsSummary(total: number, visibility: VisibilityFilter, query: string): string {
  const kind = visibility === 'all' ? '' : `${visibility} `
  const count = `${total} ${kind}${total === 1 ? 'job' : 'jobs'}`
  return query ? `${count} matching “${query}”` : count
}

// Actions on one job.
export const EDIT = 'Edit'
export const MAKE_PRIVATE = 'Make private'
export const MAKE_PUBLIC = 'Make public'
export const DELETE = 'Delete…'
export const moreActionsLabel = (title: string) => `More actions for ${title}`
export const editLabel = (title: string) => `Edit ${title}`
// The name of a button must contain the words written on it (WCAG 2.5.3, "Label in Name"), so the job comes after them.
export const makePrivateLabel = (title: string) => `${MAKE_PRIVATE}: ${title}`
export const makePublicLabel = (title: string) => `${MAKE_PUBLIC}: ${title}`

// Changing who can see a job.
export const MADE_PRIVATE = 'Made private'
export const MADE_PUBLIC = 'Made public'
export const VISIBILITY_FAILED = "Couldn't change who can see this job"
export const JOB_GONE = 'This job is no longer available'

export const makePrivateTitle = (title: string) => `Make “${title}” private?`
export const MAKE_PRIVATE_DESCRIPTION = `It leaves Explore and any community, and only you can see it. People who track it will see “${HIDDEN_NOTICE_TITLE}”; their own notes, dates and status are kept. If you make it public again, it comes back for them.`
export const makePublicTitle = (title: string) => `Make “${title}” public?`
export const MAKE_PUBLIC_DESCRIPTION = 'Everyone who is signed in can find it in Explore, read it and save it to their tracker. If it is shared in communities, it moves from their lists to Explore. You can make it private again later.'
export const MAKE_COMMUNITY = 'Share in communities'
export const makeCommunityTitle = (title: string) => `Share “${title}” only in communities?`
export const MAKE_COMMUNITY_DESCRIPTION = `Members of the communities you chose can see it, and it is not in Explore. Anyone else who tracks it will see “${HIDDEN_NOTICE_TITLE}”; their own notes, dates and status are kept.`

// Deleting a job.
export const deleteTitle = (title: string) => `Delete “${title}”?`
export const DELETE_DESCRIPTION = 'Choose what should happen. If you only want to stop sharing it, make it private instead.'
export const DELETE_CHOICES_LABEL = 'What should happen to this job'
export const DELETE_OPTION_PRIVATE = 'Make private instead'
export const DELETE_OPTION_PRIVATE_HELP = 'Nothing is deleted. Only you can see it, and you can share it again.'
export const DELETE_OPTION_REMOVE = 'Remove it'
export const DELETE_OPTION_REMOVE_HELP = "Deleted for good. It can't be restored."
export const DELETE_OPTION_FAKE = 'It was fake or misleading'
export const DELETE_OPTION_FAKE_HELP = "Deleted for good, and people who track it are told so. It can't be restored."
export const DELETE_PREVIEW_HEADING = 'If anyone tracks this job, they will see:'
export const DELETE_CONFIRM_NONE = 'Choose an option'
export const DELETE_CONFIRM_PRIVATE = MAKE_PRIVATE
export const DELETE_CONFIRM_REMOVE = 'Remove job'
export const DELETE_CONFIRM_FAKE = 'Mark as fake or misleading'
export const REMOVED = 'Job removed'
export const MARKED_FAKE = 'Marked as fake or misleading'
export const DELETE_FAILED = "Couldn't delete the job"

/** The titles the tracker shows for each outcome, so the preview and the tracker can never disagree. */
export const TRACKER_TITLES = { hidden: HIDDEN_NOTICE_TITLE, removed: REMOVED_NOTICE_TITLE, fake: FAKE_NOTICE_TITLE } as const

// Editing a job.
export const EDIT_TITLE = 'Edit job'
export const EDIT_DESCRIPTION = 'Change any field, then save. Only the fields you change are sent.'
export const SAVE_CHANGES = 'Save changes'
export const SAVING_CHANGES = 'Saving…'
export const JOB_UPDATED = 'Job updated'
export const UPDATE_FAILED = "Couldn't save the job"
export const BACK_TO_JOB = 'Back to the job'
export const VIEW_JOB = 'View job'
export const LOADING_EDIT_LABEL = 'Loading the job'
export const LOAD_EDIT_ERROR_TITLE = "Couldn't load this job"
export const NOT_OWNER_TITLE = "You can't edit this job"
export const NOT_OWNER_DESCRIPTION = 'Only the person who added a job can edit or delete it.'
export const DISCARD_TITLE = 'Discard your changes?'
export const DISCARD_DESCRIPTION = "You have changes that aren't saved. If you leave now they are lost."
export const KEEP_EDITING = 'Keep editing'
export const DISCARD_CHANGES = 'Discard changes'

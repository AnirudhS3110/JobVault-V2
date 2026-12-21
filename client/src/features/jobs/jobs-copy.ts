// The words of the jobs pages, in one place so the pages and their tests cannot drift apart.
// The unit is "job". Saving a job puts it in the tracker with the status Saved.

export const EXPLORE_TITLE = 'Explore jobs'
export const EXPLORE_DESCRIPTION = 'Public jobs shared by the community. Save the ones you want to follow.'

export const SEARCH_LABEL = 'Search jobs'
export const SEARCH_PLACEHOLDER = 'Title, company, place or skill'
export const SEARCH_MAX_LENGTH = 100
export const SEARCH_TERM_LIMIT = 5
export const SEARCH_LIMIT_HINT = `Only the first ${SEARCH_TERM_LIMIT} words are used. A job must match every one of them.`
export const CLEAR_SEARCH = 'Clear search'
export const CLEAR_SEARCH_BOX = 'Clear the search box'

export const RESULTS_LABEL = 'Jobs'
export const LOADING_JOBS_LABEL = 'Loading jobs'
export const LOAD_JOBS_ERROR_TITLE = "Couldn't load jobs"

export const NO_JOBS_TITLE = 'No public jobs yet'
export const NO_JOBS_DESCRIPTION = 'Jobs that people share publicly will appear here.'
export const NO_MATCH_TITLE = 'No jobs match your search'
export const NO_MATCH_DESCRIPTION = 'Try fewer words, or check the spelling. Search looks at title, company, place, skills and description.'
export const PAGE_BEYOND_END_TITLE = 'No jobs on this page'
export const PAGE_BEYOND_END_DESCRIPTION = 'The list is shorter than this page number.'
export const FIRST_PAGE = 'Go to first page'

export const SAVE = 'Save'
export const UNSAVE = 'Unsave'
export const OPEN_IN_TRACKER = 'Open in tracker'

export const UNSAVE_CONFIRM_TITLE = 'Remove this job from your tracker?'
export const unsaveConfirmDescription = (statusLabel: string) =>
  `This job is marked ${statusLabel} in your tracker. Removing it deletes that status and any notes and dates you added. This can't be undone.`
export const UNSAVE_CONFIRM_ACTION = 'Remove from tracker'

export const BACK_TO_EXPLORE = 'Back to Explore'
export const BACK_TO_FOR_YOU = 'Back to For you'
export const BACK_TO_TRACKER = 'Back to Tracker'
export const BACK_TO_CONTRIBUTIONS = 'Back to My contributions'
export const BACK_TO_COMMUNITY = 'Back to the community'
export const sharedInLabel = (communities: readonly { name: string }[]) => `Shared in ${communities.map(({ name }) => name).join(', ')}`
export const LOADING_JOB_LABEL = 'Loading the job'
export const LOAD_JOB_ERROR_TITLE = "Couldn't load this job"
export const NOT_AVAILABLE_TITLE = "This job isn't available"
export const NOT_AVAILABLE_DESCRIPTION = 'It may have been removed, made private by the person who shared it, shared in a community you are not in, or never existed.'
export const NO_DESCRIPTION = 'No description was provided.'

export const resultsSummary = (total: number, query: string) => {
  const count = `${total} ${total === 1 ? 'job' : 'jobs'}`
  return query ? `${count} matching “${query}”` : count
}

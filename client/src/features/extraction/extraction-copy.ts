import type { ProgressStage } from '@/features/extraction/extraction-schemas'
import { JOB_LIMITS } from '@/features/jobs/job-limits'

// The words of the Add job page. An action keeps one name from its button to its toast (docs/DECISIONS.md O10).

export const ADD_JOB_TITLE = 'Add a job'
export const ADD_JOB_DESCRIPTION = 'Read a posting from its link and check what we find before anything is saved, or enter it by hand.'

// The link form
export const URL_LABEL = 'Link to the job posting'
export const URL_HELP = 'The address of the posting. We read the public page and fill in what it says; nothing is saved until you check it.'
export const URL_SUBMIT = 'Read the posting'
export const URL_SUBMITTING = 'Starting…'
export const URL_REQUIRED = 'Paste the link to a job posting.'
export const URL_TOO_LONG = `The link must be at most ${JOB_LIMITS.url} characters.`
export const URL_NOT_ALLOWED_MESSAGE =
  'We can only read public web pages: an http or https address, without a user name or password. Check the link, or enter the job by hand.'
export const SIDE_DOOR_QUESTION = "No link, or the site won't let us read it?"
export const ENTER_BY_HAND = 'Enter it by hand'
export const USE_ANOTHER_LINK = 'Use another link'
export const PASTE_A_LINK = 'Paste a link instead'
export const LINKS_UNAVAILABLE = 'Reading links is not available on this server. Enter the job by hand.'
export const LOADING_KEY_LABEL = 'Checking for your Gemini key'

// A link shared from another app
export const NOTHING_USABLE_SHARED = 'Nothing usable was shared'
export const NOTHING_USABLE_SHARED_BODY = 'The shared text had no web link. Paste the job link here, or enter it by hand.'

// Pasting from the clipboard
export const PASTE_LINK = 'Paste link'
export const PASTE_NO_LINK = 'No job link was found on the clipboard.'
export const PASTE_REFUSED = "Couldn't read the clipboard. Paste the link here instead."

// Starting a task fails
export const LIMIT_TITLE = "You've reached the limit for reading links"
export const LIMIT_BODY = 'There is a limit on how many links can be read at once and per day. Wait for the ones in progress to finish, or enter the job by hand.'
export const TRY_AGAIN = 'Try again'
export const START_ERROR_TITLE = "Couldn't start reading the link"

// Progress
export const PROGRESS_TITLE = 'Reading the posting'
export const PROGRESS_DESCRIPTION = 'This can take a minute. The draft is kept for 24 hours, so a reload picks up where it was.'
export const PROGRESS_LIST_LABEL = 'Steps'
export const STAGE_LABELS: Record<ProgressStage, string> = {
  QUEUED: 'Waiting in line',
  URL_VALIDATED: 'Checking the address',
  OPENING_PAGE: 'Opening the page',
  EXTRACTING_METADATA: 'Reading the job details',
  NORMALIZING: 'Tidying up the details',
}
export const CURRENT_STEP = 'now'
export const STEP_DONE = 'done'
export const QUEUE_HINT = 'Still waiting to start. If nothing happens within a few minutes, enter the job by hand.'
export const LOADING_TASK_LABEL = 'Loading your draft'
export const TASK_ERROR_TITLE = "Couldn't check on the posting"
export const LOST_CONTACT = "We couldn't reach JobVault for the last check. We'll keep trying."

// A task that cannot be used
export const EXPIRED_TITLE = 'This draft has expired'
export const EXPIRED_BODY = 'Drafts are kept for 24 hours, and this one is gone or was never yours. Start again from the link, or enter the job by hand.'
export const START_AGAIN = 'Start again'
export const ALREADY_ADDED_TITLE = 'This job is already added'
export const ALREADY_ADDED_BODY = 'This draft was saved as a job earlier.'
export const VIEW_JOB = 'View job'
export const DELETED_TITLE = 'This job was added and has since been deleted'
export const DELETED_BODY = 'A draft can be saved only once. Start again from the link, or enter the job by hand.'

// Review
export const REVIEW_TITLE = 'Check the details'
export const reviewDescription = (host: string) => `Read from ${host}. Nothing is saved until you choose Add job.`
export const AI_NOTICE_TITLE = 'Some details were filled in with the help of an AI service'
export const AI_NOTICE_BODY = "The text of the page was sent to it. It can get things wrong, so check every field before you add the job."
export const missingNotice = (labels: readonly string[]) => `We couldn't find: ${labels.join(', ')}. Fill in what's missing below.`

// A post sent from the browser extension
export const LINK_NEEDED_HINT = 'LinkedIn showed no link for this post. Paste one.'
export const LIMITED_POST_NOTE = 'This post is not public on LinkedIn, so only you can keep it.'
export const CHECK_PUBLIC_NOTE = 'Check that this post is public on LinkedIn before you share it.'
export const BACK_TO_PENDING = 'Back to Pending posts'
export const RETRY_FAILED = "Couldn't try again"
export const DISMISS_FAILED = "Couldn't remove this post"

// Manual entry
export const MANUAL_TITLE = 'Enter a job by hand'
export const MANUAL_DESCRIPTION = 'Type in what the posting says. Nothing is read from the web.'

// Saving
export const ADD_JOB = 'Add job'
export const ADDING_JOB = 'Adding job…'
export const JOB_ADDED = 'Job added'
export const ADD_FAILED = "Couldn't add this job"
export const CONFIRM_NOT_COMPLETED = 'The draft is not finished yet.'

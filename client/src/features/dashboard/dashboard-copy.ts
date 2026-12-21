// The words of the dashboard, in one place so the page and its tests cannot drift apart. The definitions
// follow docs/DECISIONS.md section K and docs/API.md "Dashboard". The unit is "job", not "card".

export const DASHBOARD_TITLE = 'Dashboard'
export const DASHBOARD_DESCRIPTION = 'Where your job search stands.'

export const STAT_LABELS = {
  saved: 'Saved',
  applications: 'Applications',
  interviews: 'Interviews',
  jobsContributed: 'Jobs contributed',
} as const

export const STAT_CAPTIONS = {
  saved: 'Jobs in your tracker with the status Saved.',
  applications: 'Everything in your tracker except Saved.',
  interviews: 'Applications in Interview right now.',
  jobsContributed: "Jobs you added and haven't deleted, whoever can see them.",
} as const

export const NOTES_TITLE = 'How these numbers are counted'

export const COUNTING_NOTES = [
  'Saved and Applications together are every job in your tracker.',
  "Interviews counts the jobs whose status is Interview now. JobVault doesn't keep a history of status changes, so a job that moves on to Offer, Rejected or Withdrawn leaves the count.",
  'A tracked job still counts after its poster hides or removes it, until you delete it from your tracker.',
  'Jobs contributed includes your private jobs.',
] as const

export const BOARD_TITLE = 'Your tracker by status'

export const EMPTY_TRACKER_TITLE = 'Nothing in your tracker yet'
export const EMPTY_TRACKER_DESCRIPTION = 'Jobs you save and apply to are counted here.'

export const EXPLORE_JOBS_ACTION = 'Explore jobs'

export const LOAD_ERROR_TITLE = "Couldn't load your dashboard"
export const LOADING_LABEL = 'Loading your dashboard'

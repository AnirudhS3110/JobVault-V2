// The words of the "For you" page, in one place so the page and its tests cannot drift apart.
// The % is fit to the stated requirements, never the chance of being called.

export const TITLE = 'For you'
export const PERCENT_MEANING =
  'The % shows how well your preferences meet what the posting asks for. It is not the chance of being called.'
export const FIND_MATCHES = 'Find matches'
export const FIND_MATCHES_AGAIN = 'Find matches again'
export const LOADING = 'Loading your matches'
export const LOAD_FAILED = "Couldn't load your matches"

export const GROUP_TITLES = {
  strong: 'Strong match',
  good: 'Good match',
  weaker: 'Weaker matches',
  unscored: 'Not enough details',
} as const

export const BAND_LABELS = {
  strong: 'Strong match',
  good: 'Good match',
  weaker: 'Weaker match',
  unscored: 'Not enough details',
} as const

export const SHOW_WEAKER = 'Show weaker matches'
export const HIDE_WEAKER = 'Hide weaker matches'
export const ONLY_WEAKER = 'No strong or good matches were found. Your weaker matches are below.'
export const UNSCORED_NOTE = 'These postings list too few requirements to score.'
export const NO_SCORE = 'No score'
export const OUTDATED = 'Out of date'
export const OUTDATED_TITLE = 'Some matches are out of date'
export const OUTDATED_BODY = 'Your preferences or these jobs changed after they were scored.'

export const scoredOf = (scored: number, total: number) => `Scored ${scored} of ${total} jobs`
export const readingJobs = (considered: number) => `Reading ${considered} jobs to find the best ones`
export const RUNNING_BODY = 'Matches appear below as they finish. You can leave this page and come back later.'
export const NOTHING_NEW_TITLE = 'No other jobs fit your preferences right now'
export const NOTHING_NEW_BODY = 'New jobs can be found later. Press Find matches again after more jobs are shared.'
export const NEXT_JOBS_NOTE = 'Press Find matches again to go on to the next jobs.'

export const NEVER_RUN_TITLE = 'No matches yet'
export const NEVER_RUN_BODY = 'Press Find matches to score jobs against your preferences.'
export const NO_SUITABLE_TITLE = 'No suitable jobs found'
export const NO_SUITABLE_BODY =
  'None of the jobs read this time fits your preferences. Change your preferences, or go on to the next jobs.'
export const NO_FURTHER_SUITABLE_TITLE = 'No further suitable jobs found this time'
export const NO_FURTHER_SUITABLE_BODY =
  'None of the jobs read this time fits your preferences. Your earlier matches are still below.'

export const PROFILE_PREFERENCES_PATH = '/profile#job-preferences-title'
export const PROFILE_AI_HELP_PATH = '/profile#ai-key-title'

export const NO_PREFERENCES_TITLE = 'Save your job preferences first'
export const NO_PREFERENCES_BODY =
  'For you ranks jobs by how well your preferences meet what each posting asks for. Add your preferences on your profile, then come back.'
export const GO_TO_PREFERENCES = 'Set up job preferences'

export const NO_KEY_TITLE = 'Add your own Gemini key to find matches'
export const NO_KEY_BODY = 'Matching uses your own Gemini API key. Add one in AI help on your profile, then press Find matches.'
export const KEY_REJECTED_TITLE = 'Google refused your Gemini API key'
export const KEY_REJECTED_BODY =
  'Replace your key in AI help on your profile to find matches again. Your existing matches stay visible below.'
export const GO_TO_AI_HELP = 'Go to AI help'

export const UNAVAILABLE_TITLE = 'Matching is not available right now'
export const UNAVAILABLE_BODY =
  'You cannot start a new match run at the moment. Your existing matches stay visible below.'

export const REQUIREMENT_LABELS = {
  MET: 'Meets',
  PARTLY: 'Partly meets',
  MISSING: 'Missing',
} as const
export const NICE_TO_HAVE = 'Nice to have'
export const LIMITED_BY_EXPERIENCE = 'Score limited: this job asks for more experience than you have.'
export const SHOW_ALL_REQUIREMENTS = 'Show all requirements'
export const SHOW_FEWER_REQUIREMENTS = 'Show fewer requirements'

export const matchCount = (count: number) => `${count} ${count === 1 ? 'match' : 'matches'}`

export const INCOMPLETE_TITLE = 'Some jobs could not be scored'

export const START_ERROR_TITLES: Record<string, string> = {
  PREFERENCES_REQUIRED: 'Add your job preferences first',
  AI_KEY_REQUIRED: 'Add your own Gemini key to find matches',
  AI_KEY_REJECTED: 'Google refused your Gemini API key',
  MATCH_LIMIT_REACHED: "You've reached the match limit",
  MATCHING_UNAVAILABLE: 'Matching is not available right now',
  START_FAILED: "Couldn't find matches",
}

export const RUN_ERROR_TITLES: Record<string, string> = {
  AI_KEY_MISSING: 'Finding matches needs a working Gemini key',
  AI_KEY_REJECTED: 'Google refused your Gemini API key',
  RATE_LIMITED: "Your Gemini key's limit was reached",
  CANCELLED: 'Finding matches was cancelled',
  TIMEOUT: "Finding matches didn't finish in time",
  SCORING_FAILED: 'Scoring jobs failed',
  QUEUE_UNAVAILABLE: "Finding matches couldn't be queued",
  RUN_FAILED: 'Finding matches failed',
}

export const ERROR_FALLBACK_BODIES: Record<string, string> = {
  PREFERENCES_REQUIRED: 'Finding matches needs saved job preferences. Add them on your profile, then try again.',
  AI_KEY_REQUIRED: 'Finding matches needs a working Gemini API key. Add one in AI help on your profile, then try again.',
  AI_KEY_REJECTED: 'Google refused your Gemini API key. Replace it in AI help on your profile, then find matches again.',
  MATCH_LIMIT_REACHED: 'You can start up to 5 match runs in 24 hours. Try again later.',
  MATCHING_UNAVAILABLE: 'Finding matches is temporarily unavailable. Try again later.',
  AI_KEY_MISSING: 'Your Gemini key was removed before the jobs were scored. Add a key in AI help, then find matches again.',
  RATE_LIMITED:
    'The limit for your Gemini API key was reached before every job was scored. Wait a little, then find matches again.',
  CANCELLED: 'Your job preferences were deleted, so the run stopped.',
  TIMEOUT: 'Scoring did not finish in time. Press Find matches to try again.',
  SCORING_FAILED: 'Scoring failed. Press Find matches to try again.',
  QUEUE_UNAVAILABLE: 'The matching service was temporarily unavailable. Try again later.',
  UNKNOWN: 'Something went wrong while finding matches. Try again.',
  START_FAILED: 'Something went wrong while starting the match run. Try again.',
}

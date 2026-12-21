// The words of the "bring your own Gemini key" feature, in one place.

export const AI_STUDIO_URL = 'https://aistudio.google.com/apikey'

export const OFFER_TITLE = 'Add your Gemini key to read job links'
export const OFFER_BODY = 'Reading a link uses your own Gemini API key. You can also enter the job yourself.'
/** On the profile page, where the key is for more than links. */
export const PROFILE_OFFER_BODY =
  'Reading a job link, reading a resume and finding job matches for your preferences all use your own Gemini API key. Adding jobs by hand never needs one.'
export const REJECTED_TITLE = 'Google refused your Gemini API key'
export const REJECTED_BODY =
  'It may have been deleted or restricted. Reading a link, reading a resume and finding matches need a working key. Add a new key to use them again.'

export const GET_KEY = 'Get a key from Google AI Studio'
export const KEY_LABEL = 'Gemini API key'
export const KEY_HELP =
  "Stored encrypted and used to read links you ask it to read, read your uploaded resume, and find job matches for your preferences. Text from that page, your resume, and your preferences with the jobs' text is sent to Google under your account, so Google's terms, limits and any charges for your key apply."
export const KEY_INVALID = "That doesn't look like an API key. Copy it again from Google AI Studio."
export const SAVE_KEY = 'Save key'
export const SAVING_KEY = 'Checking with Google…'
export const KEY_SAVED = 'Gemini API key saved'

export const SECTION_TITLE = 'AI help'
export const SECTION_LOAD_FAILED = "Couldn't load your AI settings"
export const TRY_AGAIN = 'Try again'
export const KEY_WORKING = 'Your key reads the job links you add, reads your resume and finds job matches for your preferences. The text of each page, resume and job it reads is sent to Google.'
export const savedOn = (date: string) => `Saved ${date}`
export const REPLACE_KEY = 'Replace key'
export const CANCEL_REPLACE = 'Keep the current key'
export const REMOVE_KEY = 'Remove key'
export const REMOVE_TITLE = 'Remove your Gemini API key?'
export const REMOVE_BODY = 'JobVault deletes its copy and AI help turns off. The key itself keeps working until you delete it in Google AI Studio.'
export const KEY_REMOVED = 'Gemini API key removed'
export const REMOVE_FAILED = "Couldn't remove the key"

// The words of the "bring your own Gemini key" feature, in one place.

export const AI_STUDIO_URL = 'https://aistudio.google.com/apikey'

export const OFFER_TITLE = 'Fill in missing details with AI'
export const OFFER_BODY =
  "Details such as experience, skills and salary are often buried in the text of a posting. Add your own Gemini API key and Google's AI will look for them and find job matches for your preferences. Reading links works without it; reading a resume and finding matches need your key."
export const REJECTED_TITLE = 'Google refused your Gemini API key'
export const REJECTED_BODY =
  'It may have been deleted or restricted, so AI help is off. Reading links still works. Reading a resume and finding matches need a working key. Add a new key to turn AI help back on.'

export const GET_KEY = 'Get a key from Google AI Studio'
export const KEY_LABEL = 'Gemini API key'
export const KEY_HELP =
  "Stored encrypted and used to read links you ask it to read, read your uploaded resume, and find job matches for your preferences. Text from that page, your resume, and your preferences with the jobs' text is sent to Google under your account, so Google's terms, limits and any charges for your key apply."
export const KEY_INVALID = "That doesn't look like an API key. Copy it again from Google AI Studio."
export const SAVE_KEY = 'Save key'
export const SAVING_KEY = 'Checking with Google…'
export const KEY_SAVED = 'Gemini API key saved'

export const READ_AGAIN_TITLE = 'Your key was added after this page was read'
export const READ_AGAIN_BODY = 'Read the page again to let AI look for what is missing. It counts as another link, and changes you made below are not kept.'
export const READ_AGAIN = 'Read again with AI'

export const SECTION_TITLE = 'AI help'
export const SECTION_LOAD_FAILED = "Couldn't load your AI settings"
export const TRY_AGAIN = 'Try again'
export const KEY_WORKING = "AI looks for details a page doesn't list separately, such as experience, skills and salary, and finds job matches for your preferences. The text of almost every posting you read is sent to Google."
export const savedOn = (date: string) => `Saved ${date}`
export const REPLACE_KEY = 'Replace key'
export const CANCEL_REPLACE = 'Keep the current key'
export const REMOVE_KEY = 'Remove key'
export const REMOVE_TITLE = 'Remove your Gemini API key?'
export const REMOVE_BODY = 'JobVault deletes its copy and AI help turns off. The key itself keeps working until you delete it in Google AI Studio.'
export const KEY_REMOVED = 'Gemini API key removed'
export const REMOVE_FAILED = "Couldn't remove the key"

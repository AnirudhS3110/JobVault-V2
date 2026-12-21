// The words of the resume part of "Job preferences", in one place.

export const TITLE = 'Fill in from your resume'
export const INTRO = 'Upload a PDF resume and AI will draft your job preferences. Nothing is saved until you check the draft.'
export const PRIVACY =
  'Your file is stored encrypted. It is sent to Google under your own Gemini API key to be read. You can remove it at any time.'
export const FILE_LABEL = 'Resume PDF'
export const FILE_HELP = 'PDF only, up to 5 MB.'
export const LOAD_FAILED = "Couldn't load your resume"
export const TRY_AGAIN = 'Try again'

export const KEY_NEEDED_TITLE = 'Add your own Gemini key to read a resume'
export const KEY_NEEDED_BODY =
  'Reading a resume uses your own Gemini API key. Add one in AI help, then come back to upload it.'
export const AI_HELP_LINK = 'AI help'
export const KEY_REQUIRED_FALLBACK = 'Reading a resume needs a working Gemini API key. Add one in AI help, then try again.'

export const FILE_EMPTY = 'That file is empty. Choose a PDF with your resume.'
export const FILE_NOT_PDF = 'Choose a PDF file. Other file types cannot be read.'
export const FILE_TOO_LARGE = 'That file is larger than 5 MB. Choose a smaller PDF.'

export const UPLOADING_TITLE = 'Uploading your resume'
export const UPLOADING_BODY = 'This can take a moment. You can leave this page and come back later.'
export const STARTING_READ_TITLE = 'Starting to read your resume'
export const STARTING_READ_BODY = 'This will only take a moment. You can leave this page and come back later.'
export const READING_TITLE = 'Reading your resume'
export const READING_BODY =
  'AI is reading your resume. This can take a minute. You can leave this page and come back later.'

export const uploadedOn = (date: string) => `Uploaded ${date}`
export const READ_AGAIN = 'Read again'
export const REPLACE = 'Replace'
export const REMOVE = 'Remove'
export const REVIEW_DRAFT = 'Review draft'
export const DISCARD_DRAFT = 'Discard draft'

export const REMOVE_TITLE = 'Remove your resume?'
export const REMOVE_BODY =
  'Your resume and any draft read from it will be deleted. Your saved job preferences stay. This cannot be undone.'
export const REMOVED = 'Resume removed'
export const REMOVE_FAILED = "Couldn't remove your resume"

export const DRAFT_NOTICE_TITLE = 'Check the details read from your resume'
export const DRAFT_NOTICE_BODY =
  'AI read your resume and filled in these details. It can get things wrong, so check every field. Nothing is saved yet.'
export const DRAFT_WAITING_TITLE = 'A draft from your resume is ready'
export const DRAFT_WAITING_BODY =
  'AI read your resume. Choose Review draft when you are ready; your form will not be changed until then.'
export const DRAFT_CLEAR_FAILED = "Couldn't clear the resume draft"

export const READ_FAILED_TITLE = "Couldn't read your resume"
export const READ_FAILED_FALLBACK = 'Reading your resume did not finish. Try again, or fill in your preferences by hand.'
export const NOTHING_FOUND_TITLE = 'No roles or skills found in your resume'
export const NOTHING_FOUND_FALLBACK = 'Choose another PDF, or fill in your preferences by hand.'
export const AI_KEY_FAILED_TITLE = 'Reading your resume needs a working Gemini key'
export const AI_KEY_FAILED_FALLBACK = 'Add or replace your Gemini API key in AI help, then read your resume again.'

export const UPLOAD_ERROR_TITLE = "Couldn't upload your resume"
export const READ_ERROR_TITLE = "Couldn't start reading your resume"
export const INVALID_RESUME_TITLE = "That file isn't a valid PDF"
export const INVALID_RESUME_FALLBACK = 'The file is empty or could not be read as a PDF. Choose another PDF file.'
export const TOO_LARGE_TITLE = 'That file is too large'
export const TOO_LARGE_FALLBACK = 'Resumes can be at most 5 MB. Choose a smaller PDF file.'
export const TYPE_NOT_SUPPORTED_TITLE = 'That file is not a PDF'
export const TYPE_NOT_SUPPORTED_FALLBACK = 'Only PDF files can be read. Choose a PDF file.'
export const LIMIT_REACHED_TITLE = "You've reached the limit for reading resumes"
export const LIMIT_REACHED_FALLBACK =
  'You can start up to 10 reads in 24 hours. Try again later, or fill in your preferences by hand.'
export const UNAVAILABLE_TITLE = "Reading resumes isn't available right now"
export const UNAVAILABLE_FALLBACK =
  'The service that reads resumes is not reachable. Try again in a little while, or fill in your preferences by hand.'
export const READ_NOT_FOUND_TITLE = 'Your resume is no longer stored'
export const READ_NOT_FOUND_FALLBACK = 'Choose a PDF resume to upload.'
export const READ_BUSY_TITLE = 'Your resume is already being read'
export const READ_BUSY_FALLBACK = 'Wait for the read in progress to finish.'

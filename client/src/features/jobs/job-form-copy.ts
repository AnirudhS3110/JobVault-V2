import { JOB_LIMITS } from '@/features/jobs/job-limits'

// The words of the job form, shared by editing (Stage 7) and adding (Stage 8).

export const FIELD_LABELS = {
  title: 'Job title',
  company: 'Company',
  department: 'Department',
  sourceUrl: 'Original posting',
  applicationUrl: 'Apply link',
  location: 'Place',
  employmentType: 'Kind of work',
  experience: 'Experience',
  salary: 'Salary',
  internshipDuration: 'Internship duration',
  closingDate: 'Closing date',
  skills: 'Skills',
  description: 'Description',
  contactEmails: 'HR emails',
  contactPhones: 'HR phone numbers',
  visibility: 'Who can see this job',
} as const

export const CONTACT_HELP = 'Everyone who can see this job will see these. Leave them out if HR did not share them for applicants.'

export const FIELD_HELP = {
  sourceUrl: 'The address of the posting, starting with http:// or https://.',
  applicationUrl: 'Where to apply, if it is not the posting itself. Optional.',
  employmentType: 'For example Full-time or Contract. Optional.',
  internshipDuration: 'For internships, for example 3 months. Optional.',
  closingDate: 'Optional. Past dates are allowed.',
  skills: `Up to ${JOB_LIMITS.skills}. Press Enter or comma to add one.`,
  description: 'Plain text. Line breaks are kept.',
  contactEmails: CONTACT_HELP,
  contactPhones: CONTACT_HELP,
} as const

export const SKILLS_LIST_LABEL = 'Added skills'
export const HR_EMAILS_LIST_LABEL = 'Added HR emails'
export const HR_PHONES_LIST_LABEL = 'Added HR phone numbers'
export const DEPARTMENT_NOT_STATED = 'Not stated'
export const SECTION_BASICS = 'The posting'
export const SECTION_DETAILS = 'Details'
export const SECTION_ABOUT = 'About the job'

export const VISIBILITY_PUBLIC_LABEL = 'Public'
export const VISIBILITY_PUBLIC_HELP = 'Everyone signed in can find it in Explore and save it.'
export const VISIBILITY_PRIVATE_LABEL = 'Private'
export const VISIBILITY_PRIVATE_HELP = 'Only you can see it. People who already track it will see that it is no longer shared with them.'
export const VISIBILITY_COMMUNITY_LABEL = 'Community'
export const VISIBILITY_COMMUNITY_HELP = 'Only members of the communities you choose can see it. It is not in Explore.'
export const COMMUNITIES_LEGEND = 'Share in'
export const COMMUNITIES_REQUIRED = 'Choose at least one community.'
export const COMMUNITIES_TOO_MANY = `Choose at most ${JOB_LIMITS.communities} communities.`
export const COMMUNITIES_LOADING = 'Loading your communities'
export const COMMUNITIES_LOAD_ERROR = "Couldn't load your communities"
export const COMMUNITIES_NONE = 'There is no community you can share in yet.'
export const COMMUNITIES_NONE_LINK = 'Go to Communities'

export const requiredMessage = (label: string) => `${label} is required`
export const tooLongMessage = (label: string, max: number) => `${label} must be at most ${max} characters`
export const URL_INVALID = 'Enter a web address that starts with http:// or https://, without a user name or password.'
export const DATE_INVALID = 'Enter a real date.'
export const VISIBILITY_REQUIRED = 'Choose who can see this job.'
export const skillTooLong = `A skill must be at most ${JOB_LIMITS.skill} characters.`
export const SKILL_DUPLICATE = 'That skill is already in the list.'
export const tooManySkills = `You can add up to ${JOB_LIMITS.skills} skills.`
export const EMAIL_INVALID = 'Enter a valid email address.'
export const emailTooLong = `An email address must be at most ${JOB_LIMITS.contactEmail} characters.`
export const EMAIL_DUPLICATE = 'That email is already in the list.'
export const tooManyEmails = `You can add up to ${JOB_LIMITS.contactEmails} email addresses.`
export const PHONE_INVALID = 'Enter a phone number with 7 to 15 digits, using only spaces, +, (, ), -, or . (with + first).'
export const phoneTooLong = `A phone number must be at most ${JOB_LIMITS.contactPhone} characters.`
export const PHONE_DUPLICATE = 'That phone number is already in the list.'
export const tooManyPhones = `You can add up to ${JOB_LIMITS.contactPhones} phone numbers.`

export const characterCounter = (used: number, max: number) => `${used} / ${max}`
export const CLEAR_DATE = 'Clear date'

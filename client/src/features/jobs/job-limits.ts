/**
 * The server's input limits for a job (docs/API.md "Jobs", "Input rules"), in one place so the form, its messages
 * and its tests cannot drift apart. The server stays the authority.
 */
export const JOB_LIMITS = {
  title: 200,
  company: 200,
  url: 2048,
  description: 20000,
  location: 200,
  experience: 200,
  salary: 200,
  employmentType: 100,
  internshipDuration: 100,
  skills: 30,
  communities: 10,
  skill: 50,
  contactEmails: 5,
  contactPhones: 5,
  contactEmail: 254,
  contactPhone: 30,
} as const

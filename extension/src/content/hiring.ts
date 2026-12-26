/**
 * Decides by words whether a post offers a job. At least two signs are needed, and a job-seeker
 * post is rejected unless it says "we are hiring" (or similar).
 */

const STRONG = /\b(?:we(?:['’]re| are)|is|are|i['’]?m|i am|now|urgently)\s+hiring\b|\bhiring\s*(?:alert|now|for|:|\|)/i

const ROLE =
  '(?:engineer|developer|programmer|sde|sdet|devops|qa|tester|analyst|scientist|architect|administrator|designer|consultant|associate|specialist|executive|manager|lead|officer|recruiter|accountant|writer|technician|trainee|apprentice|intern(?:ship)?|fresher|graduate)s?'

/** "Acme hiring Software Engineer", without a verb. Not advice about hiring managers or news that hiring stopped. */
const HIRING_ROLE = new RegExp(
  String.raw`(?<!\b(?:not|never|stop|stopped|pause|paused|before|after|when|while|about|of|in|by)\s)\bhiring\s+(?!managers?\b|process|teams?\b)[^\n.!?]{0,60}?\b${ROLE}\b`,
  'i',
)
const WANTS_ROLE = new RegExp(String.raw`\b(?:we(?:['’]re| are)|is|are)\s+(?:looking for|seeking|recruiting)\b[^\n.!?]{0,60}?\b${ROLE}\b`, 'i')

const OFFER = [
  // One sign, however it is worded.
  new RegExp([STRONG, HIRING_ROLE, WANTS_ROLE, /\bhiring\s*[–—!]|\bhiring\s+-/].map((pattern) => pattern.source).join('|'), 'i'),
  /#(?:hiring|wearehiring|nowhiring)\b/i,
  /\b(?:job|open(?:ing)?s?|vacanc(?:y|ies))\b[\s\S]*\b(?:apply|position|role)\b/i,
  /\bjob\s+(?:alert|opening|opportunity|vacancy)\b/i,
  /\b(?:off[\s-]?campus|recruitment|hiring|walk[\s-]?in)\s+(?:drive|interview)s?\b/i,
  /\bapply\s+(?:here|now|before|link|at|by)\b/i,
  /\b(?:send|share|drop|mail)\b.{0,40}\b(?:resume|cv)\b/i,
  /\blast date\b/i,
]

/** What a job post tells about the job or how to reach them. One sign together; it never makes a job post by itself. */
const DETAILS = [
  /\b(?:role|position|experience|eligibility|location|salary|stipend|ctc|qualification|job type|compensation)\s*[:\-–]/i,
  /\b\d+\s*(?:\+|(?:-|–|to)\s*\d+)?\s*(?:years?|yrs?)\b(?:\s+of)?(?:\s+\w+){0,2}\s+exp(?:erience)?\b/i,
  /\d\s*(?:lpa|lakhs?\s+per\s+annum)\b/i,
  /\bfreshers?\s+(?:are\s+)?(?:welcome|eligible|can\s+apply)\b/i,
  /\b20\d\d\s+(?:batch|pass[\s-]?outs?|graduates?)\b/i,
  /\b(?:notice period|immediate joiners?)\b/i,
  /\blnkd\.in\/|\blink in (?:the )?(?:first )?comments?\b|\b(?:dm|message) me\b|\w@[\w-]+\.\w/i,
]

const SEEKER = /#?\bopen\s?to\s?work\b|\b(?:i am|i['’]?m)\s+(?:actively\s+)?(?:looking|searching)\s+for\s+(?:an?\s+|new\s+)*(?:job|role|opportunit|internship|position)/i

export function isHiringPost(text: string): boolean {
  const normalized = text.normalize('NFKC')
  const strong = STRONG.test(normalized)
  if (SEEKER.test(normalized) && !strong) return false
  let signs = 0
  for (const pattern of OFFER) {
    if (pattern.test(normalized)) signs += 1
  }
  if (DETAILS.some((pattern) => pattern.test(normalized))) signs += 1
  return signs >= 2
}

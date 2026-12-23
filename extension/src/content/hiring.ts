/**
 * Decides by words whether a post offers a job. At least two signs are needed, and a job-seeker
 * post is rejected unless it says "we are hiring" (or similar).
 */

const STRONG = /\b(?:we(?:['’]re| are)|is|are|i['’]?m|i am|now|urgently)\s+hiring\b|\bhiring\s*(?:alert|now|for|:|\|)/i

const OFFER = [
  STRONG,
  /#(?:hiring|wearehiring|nowhiring)\b/i,
  /\b(?:job|open(?:ing)?s?|vacanc(?:y|ies))\b[\s\S]*\b(?:apply|position|role)\b/i,
  /\bapply\s+(?:here|now|before|link|at|by)\b/i,
  /\b(?:send|share|drop|mail)\b.{0,40}\b(?:resume|cv)\b/i,
  /\blast date\b/i,
]

const DETAIL = /\b(?:role|position|experience|eligibility|location|salary|stipend|ctc|qualification|job type|compensation)\s*[:\-–]/i

const SEEKER = /#?\bopen\s?to\s?work\b|\b(?:i am|i['’]?m)\s+(?:actively\s+)?(?:looking|searching)\s+for\s+(?:an?\s+|new\s+)*(?:job|role|opportunit|internship|position)/i

export function isHiringPost(text: string): boolean {
  const normalized = text.normalize('NFKC')
  const strong = STRONG.test(normalized)
  if (SEEKER.test(normalized) && !strong) return false
  let signs = 0
  for (const pattern of OFFER) {
    if (pattern.test(normalized)) signs += 1
  }
  if (DETAIL.test(normalized)) signs += 1
  return signs >= 2
}

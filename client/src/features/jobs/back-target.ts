import { BACK_TO_COMMUNITY, BACK_TO_CONTACTS, BACK_TO_CONTRIBUTIONS, BACK_TO_EXPLORE, BACK_TO_FOR_YOU, BACK_TO_TRACKER } from '@/features/jobs/jobs-copy'

export interface BackTarget {
  to: string
  label: string
}

/**
 * Where "back" goes from a job page: the page the person came from, with its search and page number, when that was
 * Explore, the tracker, My Contributions or a community; Explore otherwise (a pasted link, a reload that lost the state). Only those places
 * are accepted, so text in the state can never send someone elsewhere.
 */
export function backTarget(state: unknown): BackTarget {
  const from = typeof state === 'object' && state !== null && 'from' in state ? state.from : undefined
  if (typeof from === 'string') {
    if (from === '/tracker' || from.startsWith('/tracker?')) return { to: from, label: BACK_TO_TRACKER }
    if (from === '/contacts' || from.startsWith('/contacts?')) return { to: from, label: BACK_TO_CONTACTS }
    if (from === '/contributions' || from.startsWith('/contributions?')) return { to: from, label: BACK_TO_CONTRIBUTIONS }
    if (/^\/communities\/[a-f0-9]{24}(\?|$)/i.test(from)) return { to: from, label: BACK_TO_COMMUNITY }
    if (from === '/explore' || from.startsWith('/explore?')) return { to: from, label: BACK_TO_EXPLORE }
    if (from === '/for-you' || from.startsWith('/for-you?')) return { to: from, label: BACK_TO_FOR_YOU }
  }
  return { to: '/explore', label: BACK_TO_EXPLORE }
}

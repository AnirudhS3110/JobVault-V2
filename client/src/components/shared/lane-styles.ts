import type { ApplicationStatus } from '@/types/application-status'

// Tailwind needs whole class names in the source, so each status spells out its own.
// The ring on a card that has just landed in a lane (tracker only) uses its status colour.
export const LANE_LANDED_RINGS: Record<ApplicationStatus, string> = {
  SAVED: 'outline-status-saved-foot',
  APPLIED: 'outline-status-applied-foot',
  ASSESSMENT: 'outline-status-assessment-foot',
  INTERVIEW: 'outline-status-interview-foot',
  OFFER: 'outline-status-offer-foot',
  REJECTED: 'outline-status-rejected-foot',
  WITHDRAWN: 'outline-status-withdrawn-foot',
}

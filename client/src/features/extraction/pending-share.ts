// A job link shared while the visitor is signed out is kept for this tab until they are signed in,
// like the invite code (features/communities/pending-invite.ts). Only a checked web address is stored
// and read back, never a route path, so a tampered value cannot send anyone anywhere else.

import { usableSharedLink } from '@/features/extraction/shared-link'
import { nextPendingOrder, PENDING_ORDER_KEYS, readPendingOrder } from '@/lib/pending-order'

const STORAGE_KEY = 'jobvault.pending-share-link'

/** Remembers a shared job link when it is a usable web address; anything else is ignored. */
export function rememberSharedLink(value: string): void {
  const link = usableSharedLink(value)
  if (link === null) return
  try {
    window.sessionStorage.setItem(STORAGE_KEY, link)
    window.sessionStorage.setItem(PENDING_ORDER_KEYS.share, String(nextPendingOrder()))
  } catch {
    // Storage is blocked: the person can share the link again after signing in.
  }
}

export function pendingSharedLink(): string | null {
  try {
    return usableSharedLink(window.sessionStorage.getItem(STORAGE_KEY))
  } catch {
    return null
  }
}

export function pendingSharedLinkOrder(): number {
  return readPendingOrder('share')
}

export function forgetSharedLink(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY)
    window.sessionStorage.removeItem(PENDING_ORDER_KEYS.share)
  } catch {
    // Nothing could have been stored either.
  }
}

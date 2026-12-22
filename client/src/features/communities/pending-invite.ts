// Google sign-in always comes back to the home page (docs/DECISIONS.md D7), so a visitor who opens an invite link
// would lose it. The code is kept for this tab only, until they are signed in. Only invite links are kept, and only the
// code is read back, so nothing stored here can send anyone anywhere else.

import { nextPendingOrder, PENDING_ORDER_KEYS, readPendingOrder } from '@/lib/pending-order'

const STORAGE_KEY = 'jobvault.pending-invite'

/** 16 random bytes in base64url, as the server makes them. */
export function isInviteCode(value: string): boolean {
  return /^[A-Za-z0-9_-]{22}$/.test(value)
}

export function invitePath(code: string): string {
  return `/invite/${code}`
}

/** Remembers the invite when `pathname` is an invite link; any other page is ignored. */
export function rememberInvite(pathname: string): void {
  const code = /^\/invite\/([^/]+)\/?$/.exec(pathname)?.[1]
  if (code === undefined || !isInviteCode(code)) return
  try {
    window.sessionStorage.setItem(STORAGE_KEY, code)
    window.sessionStorage.setItem(PENDING_ORDER_KEYS.invite, String(nextPendingOrder()))
  } catch {
    // Storage is blocked: the person can open the link again after signing in.
  }
}

export function pendingInvite(): string | null {
  try {
    const code = window.sessionStorage.getItem(STORAGE_KEY)
    return code !== null && isInviteCode(code) ? code : null
  } catch {
    return null
  }
}

/** When the pending invite was stored, for choosing between it and a shared link. */
export function pendingInviteOrder(): number {
  return readPendingOrder('invite')
}

export function forgetInvite(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY)
    window.sessionStorage.removeItem(PENDING_ORDER_KEYS.invite)
  } catch {
    // Nothing could have been stored either.
  }
}

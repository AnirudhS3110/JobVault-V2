// Remembers which pending return (an invite or a shared link) was stored most recently, so both
// cannot redirect the person after sign-in. Each record keeps its own order number; no extra key is
// left behind after it is forgotten.

export const PENDING_ORDER_KEYS = {
  invite: 'jobvault.pending-invite-order',
  share: 'jobvault.pending-share-order',
} as const

export type PendingOrderKind = keyof typeof PENDING_ORDER_KEYS

/** The next order number, higher than any pending record's current one. */
export function nextPendingOrder(): number {
  try {
    const current = Object.values(PENDING_ORDER_KEYS).map((key) => Number(window.sessionStorage.getItem(key)) || 0)
    return Math.max(0, ...current) + 1
  } catch {
    return 0
  }
}

export function readPendingOrder(kind: PendingOrderKind): number {
  try {
    const value = Number(window.sessionStorage.getItem(PENDING_ORDER_KEYS[kind]))
    return Number.isFinite(value) ? value : 0
  } catch {
    return 0
  }
}

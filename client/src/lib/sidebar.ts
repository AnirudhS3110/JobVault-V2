/**
 * The sidebar fold choice, saved under `jobvault.sidebar`. Reading and saving are best effort: a blocked storage
 * (private mode, browser settings) falls back to the expanded sidebar and must never break the shell.
 */
export type SidebarMode = 'expanded' | 'collapsed'

export const SIDEBAR_STORAGE_KEY = 'jobvault.sidebar'

export function isSidebarMode(value: unknown): value is SidebarMode {
  return value === 'expanded' || value === 'collapsed'
}

/** The saved choice, or `expanded` when nothing valid is saved or storage is unavailable. */
export function readStoredSidebar(): SidebarMode {
  try {
    const value = window.localStorage.getItem(SIDEBAR_STORAGE_KEY)
    return isSidebarMode(value) ? value : 'expanded'
  } catch {
    return 'expanded'
  }
}

/** Saving is best effort: a blocked storage must not stop the sidebar from folding for this page view. */
export function storeSidebar(mode: SidebarMode): void {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, mode)
  } catch {
    // Intentionally ignored: see the comment above. The fold still applies for this page view.
  }
}

import { describe, expect, it, vi } from 'vitest'
import { isSidebarMode, readStoredSidebar, SIDEBAR_STORAGE_KEY, storeSidebar } from '@/lib/sidebar'

describe('sidebar preference', () => {
  it('defaults to expanded when nothing is saved', () => {
    expect(readStoredSidebar()).toBe('expanded')
  })

  it('reads a saved collapsed or expanded choice and ignores anything else', () => {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, 'collapsed')
    expect(readStoredSidebar()).toBe('collapsed')
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, 'expanded')
    expect(readStoredSidebar()).toBe('expanded')
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, 'sideways')
    expect(readStoredSidebar()).toBe('expanded')
    expect(isSidebarMode('collapsed')).toBe(true)
    expect(isSidebarMode(null)).toBe(false)
  })

  it('falls back to expanded when storage cannot be read', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(readStoredSidebar()).toBe('expanded')
    getItem.mockRestore()
  })

  it('saves the choice and does not throw when storage is blocked', () => {
    storeSidebar('collapsed')
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe('collapsed')
    storeSidebar('expanded')
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe('expanded')

    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(() => storeSidebar('collapsed')).not.toThrow()
    setItem.mockRestore()
  })
})

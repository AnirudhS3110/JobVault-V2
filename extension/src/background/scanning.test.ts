import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  handlePermissionsRemoved,
  initScanning,
  LINKEDIN_ORIGIN,
  startScanning,
  stopScanning,
  updateBadge,
} from './scanning'

interface FakeChrome {
  data: Record<string, unknown>
  registered: chrome.scripting.RegisteredContentScript[]
  storageGet: ReturnType<typeof vi.fn>
  storageSet: ReturnType<typeof vi.fn>
  register: ReturnType<typeof vi.fn>
  unregister: ReturnType<typeof vi.fn>
  executeScript: ReturnType<typeof vi.fn>
  sendMessage: ReturnType<typeof vi.fn>
  removePermission: ReturnType<typeof vi.fn>
  containsPermission: ReturnType<typeof vi.fn>
  setBadgeText: ReturnType<typeof vi.fn>
}

function installChrome(): FakeChrome {
  const fake: FakeChrome = {
    data: {},
    registered: [],
    storageGet: vi.fn((keys?: string | string[] | null) => {
      const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(fake.data)
      const out: Record<string, unknown> = {}
      for (const key of list) if (key in fake.data) out[key] = fake.data[key]
      return Promise.resolve(out)
    }),
    storageSet: vi.fn((items: Record<string, unknown>) => {
      Object.assign(fake.data, items)
      return Promise.resolve()
    }),
    register: vi.fn((scripts: chrome.scripting.RegisteredContentScript[]) => {
      for (const script of scripts) {
        if (script.id && fake.registered.some((entry) => entry.id === script.id)) {
          throw new Error(`duplicate script id ${script.id}`)
        }
        fake.registered.push(script)
      }
      return Promise.resolve()
    }),
    unregister: vi.fn(({ ids }: { ids: string[] }) => {
      fake.registered = fake.registered.filter((entry) => !entry.id || !ids.includes(entry.id))
      return Promise.resolve()
    }),
    executeScript: vi.fn(() => Promise.resolve([])),
    sendMessage: vi.fn(() => Promise.resolve({ ok: true })),
    removePermission: vi.fn(() => Promise.resolve(true)),
    containsPermission: vi.fn(() => Promise.resolve(true)),
    setBadgeText: vi.fn(() => Promise.resolve()),
  }
  const chromeFake = {
    storage: { local: { get: fake.storageGet, set: fake.storageSet } },
    scripting: {
      getRegisteredContentScripts: vi.fn(() => Promise.resolve([...fake.registered])),
      registerContentScripts: fake.register,
      unregisterContentScripts: fake.unregister,
      executeScript: fake.executeScript,
    },
    tabs: {
      query: vi.fn(() =>
        Promise.resolve([
          { id: 1, url: 'https://www.linkedin.com/feed/foryou/' },
          { id: 2, url: 'https://example.test/page' },
        ]),
      ),
      sendMessage: fake.sendMessage,
    },
    permissions: {
      remove: fake.removePermission,
      contains: fake.containsPermission,
    },
    action: {
      setBadgeText: fake.setBadgeText,
    },
  }
  ;(globalThis as unknown as { chrome: unknown }).chrome = chromeFake
  return fake
}

let fake: FakeChrome

beforeEach(() => {
  fake = installChrome()
})

describe('startScanning', () => {
  it('registers both content scripts as kept across restarts and injects open LinkedIn tabs', async () => {
    await startScanning()
    expect(fake.data.scanning).toBe(true)
    expect(fake.register).toHaveBeenCalledTimes(1)
    const registered = fake.register.mock.calls[0]?.[0] as chrome.scripting.RegisteredContentScript[]
    expect(registered).toEqual([
      expect.objectContaining({
        id: 'jobvault-page-ids',
        matches: [LINKEDIN_ORIGIN],
        js: ['page-ids.js'],
        runAt: 'document_start',
        world: 'MAIN',
        persistAcrossSessions: true,
      }),
      expect.objectContaining({
        id: 'jobvault-feed',
        matches: [LINKEDIN_ORIGIN],
        js: ['feed.js'],
        runAt: 'document_idle',
        persistAcrossSessions: true,
      }),
    ])
    expect(fake.executeScript).toHaveBeenCalledTimes(2)
    expect(fake.executeScript).toHaveBeenNthCalledWith(1, {
      target: { tabId: 1 },
      files: ['page-ids.js'],
      world: 'MAIN',
    })
    expect(fake.executeScript).toHaveBeenNthCalledWith(2, {
      target: { tabId: 1 },
      files: ['feed.js'],
    })
    for (const call of fake.executeScript.mock.calls) {
      expect((call[0] as { target: { tabId: number } }).target.tabId).toBe(1)
    }
  })

  it('changes nothing on a second start', async () => {
    await startScanning()
    await startScanning()
    expect(fake.register).toHaveBeenCalledTimes(1)
    expect(fake.executeScript).toHaveBeenCalledTimes(2)
    expect(fake.storageSet).toHaveBeenCalledTimes(1)
  })
})

describe('stopScanning', () => {
  it('tells open LinkedIn tabs to stop, unregisters the scripts and keeps the permission', async () => {
    await startScanning()
    fake.sendMessage.mockClear()
    await stopScanning()
    expect(fake.sendMessage).toHaveBeenCalledTimes(1)
    expect(fake.sendMessage).toHaveBeenCalledWith(1, { type: 'SCANNING_OFF' })
    expect(fake.unregister).toHaveBeenCalledWith({ ids: ['jobvault-page-ids', 'jobvault-feed'] })
    expect(fake.data.scanning).toBe(false)
    expect(fake.removePermission).not.toHaveBeenCalled()
  })

  it('turns off when the permission is removed in the browser settings', async () => {
    await startScanning()
    await handlePermissionsRemoved({ origins: [LINKEDIN_ORIGIN] })
    expect(fake.sendMessage).toHaveBeenCalledWith(1, { type: 'SCANNING_OFF' })
    expect(fake.unregister).toHaveBeenCalledWith({ ids: ['jobvault-page-ids', 'jobvault-feed'] })
    expect(fake.data.scanning).toBe(false)
  })

  it('ignores removal of other permissions', async () => {
    await startScanning()
    fake.unregister.mockClear()
    await handlePermissionsRemoved({ origins: ['https://example.test/*'] })
    expect(fake.unregister).not.toHaveBeenCalled()
    expect(fake.data.scanning).toBe(true)
  })
})

describe('initScanning', () => {
  it('registers missing scripts when scanning was already on', async () => {
    fake.data.scanning = true
    await initScanning()
    expect(fake.register).toHaveBeenCalledTimes(1)
  })

  it('registers the scripts once when the browser starts it twice at the same time', async () => {
    fake.data.scanning = true
    await expect(Promise.all([initScanning(), initScanning({ openTabs: true })])).resolves.toBeDefined()
    expect(fake.register).toHaveBeenCalledTimes(1)
    expect(fake.registered).toHaveLength(2)
  })

  it('scans LinkedIn tabs that are already open after the extension was reloaded, only while scanning is on', async () => {
    await initScanning({ openTabs: true })
    expect(fake.executeScript).not.toHaveBeenCalled()
    fake.data.scanning = true
    await initScanning()
    expect(fake.executeScript).not.toHaveBeenCalled()
    await initScanning({ openTabs: true })
    expect(fake.executeScript).toHaveBeenCalledWith({ target: { tabId: 1 }, files: ['feed.js'] })
  })

  it('turns scanning off if the permission is gone', async () => {
    fake.data.scanning = true
    fake.registered = [{ id: 'jobvault-feed' } as chrome.scripting.RegisteredContentScript]
    fake.containsPermission.mockResolvedValue(false)
    await initScanning()
    expect(fake.data.scanning).toBe(false)
    expect(fake.unregister).toHaveBeenCalledWith({ ids: ['jobvault-feed'] })
    expect(fake.removePermission).not.toHaveBeenCalled()
  })
})

describe('updateBadge', () => {
  it('shows the count, and empty for zero', async () => {
    await updateBadge(12)
    expect(fake.setBadgeText).toHaveBeenLastCalledWith({ text: '12' })
    await updateBadge(0)
    expect(fake.setBadgeText).toHaveBeenLastCalledWith({ text: '' })
  })
})

describe('open tabs that cannot be read', () => {
  it('still turns scanning on for the others', async () => {
    fake.executeScript.mockRejectedValueOnce(new Error('The tab was discarded'))
    await expect(startScanning()).resolves.toBeUndefined()
    expect(fake.data.scanning).toBe(true)
  })
})

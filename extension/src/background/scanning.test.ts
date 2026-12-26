import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { WEB_HOST_PERMISSIONS } from '../manifest'
import { isWebScanned, WEB_EXCLUDED_MATCHES } from './sites'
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
  tabs: { id: number; url?: string }[]
  storageGet: ReturnType<typeof vi.fn>
  storageSet: ReturnType<typeof vi.fn>
  register: ReturnType<typeof vi.fn>
  update: ReturnType<typeof vi.fn>
  unregister: ReturnType<typeof vi.fn>
  executeScript: ReturnType<typeof vi.fn>
  sendMessage: Mock<(tabId: number, message: unknown) => Promise<unknown>>
  removePermission: ReturnType<typeof vi.fn>
  containsPermission: ReturnType<typeof vi.fn>
  setBadgeText: ReturnType<typeof vi.fn>
}

const WEB_SCRIPT = {
  id: 'jobvault-web',
  matches: [...WEB_HOST_PERMISSIONS],
  excludeMatches: [...WEB_EXCLUDED_MATCHES],
  js: ['web.js'],
  runAt: 'document_idle',
  world: 'ISOLATED',
  allFrames: true,
  persistAcrossSessions: true,
}

function installChrome(): FakeChrome {
  const fake: FakeChrome = {
    data: {},
    registered: [],
    tabs: [
      { id: 1, url: 'https://www.linkedin.com/feed/foryou/' },
      { id: 2, url: 'https://example.test/page' },
    ],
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
    update: vi.fn((scripts: chrome.scripting.RegisteredContentScript[]) => {
      for (const script of scripts) {
        const index = fake.registered.findIndex((entry) => entry.id === script.id)
        if (index < 0) throw new Error(`unknown script id ${script.id}`)
        fake.registered[index] = script
      }
      return Promise.resolve()
    }),
    unregister: vi.fn(({ ids }: { ids: string[] }) => {
      fake.registered = fake.registered.filter((entry) => !entry.id || !ids.includes(entry.id))
      return Promise.resolve()
    }),
    executeScript: vi.fn(() => Promise.resolve([])),
    sendMessage: vi.fn<(tabId: number, message: unknown) => Promise<unknown>>(() => Promise.resolve({ ok: true })),
    removePermission: vi.fn(() => Promise.resolve(true)),
    containsPermission: vi.fn(() => Promise.resolve(true)),
    setBadgeText: vi.fn(() => Promise.resolve()),
  }
  const chromeFake = {
    storage: { local: { get: fake.storageGet, set: fake.storageSet } },
    scripting: {
      getRegisteredContentScripts: vi.fn(() => Promise.resolve([...fake.registered])),
      registerContentScripts: fake.register,
      updateContentScripts: fake.update,
      unregisterContentScripts: fake.unregister,
      executeScript: fake.executeScript,
    },
    tabs: {
      query: vi.fn(() => Promise.resolve(fake.tabs)),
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
  it('registers all three content scripts as kept across restarts and injects open tabs', async () => {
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
      expect.objectContaining(WEB_SCRIPT),
    ])
    expect(fake.executeScript).toHaveBeenCalledTimes(3)
    expect(fake.executeScript).toHaveBeenCalledWith({
      target: { tabId: 1 },
      files: ['page-ids.js'],
      world: 'MAIN',
    })
    expect(fake.executeScript).toHaveBeenCalledWith({
      target: { tabId: 1 },
      files: ['feed.js'],
    })
    expect(fake.executeScript).toHaveBeenCalledWith({
      target: { tabId: 2, allFrames: true },
      files: ['web.js'],
    })
  })

  it('does not inject into tabs that are excluded from web scanning', async () => {
    fake.tabs = [
      { id: 1, url: 'https://www.linkedin.com/feed/' },
      { id: 2, url: 'https://mail.google.com/mail/u/0/' },
      { id: 3, url: 'https://www.google.com/search?q=jobs' },
      { id: 4, url: 'https://careers.example.com/jobs' },
    ]
    await startScanning()
    const targets = fake.executeScript.mock.calls.map(
      (call) => (call[0] as { target: { tabId: number } }).target.tabId,
    )
    expect(targets).not.toContain(2)
    expect(targets).not.toContain(3)
    expect(targets).toContain(4)
  })

  it('changes nothing on a second start', async () => {
    await startScanning()
    await startScanning()
    expect(fake.register).toHaveBeenCalledTimes(1)
    expect(fake.executeScript).toHaveBeenCalledTimes(3)
    expect(fake.storageSet).toHaveBeenCalledTimes(1)
  })
})

describe('stopScanning', () => {
  it('tells open scanned tabs to stop, unregisters the scripts and keeps the permission', async () => {
    await startScanning()
    fake.sendMessage.mockClear()
    await stopScanning()
    expect(fake.sendMessage).toHaveBeenCalledTimes(2)
    expect(fake.sendMessage).toHaveBeenCalledWith(1, { type: 'SCANNING_OFF' })
    expect(fake.sendMessage).toHaveBeenCalledWith(2, { type: 'SCANNING_OFF' })
    expect(fake.unregister).toHaveBeenCalledWith({ ids: ['jobvault-page-ids', 'jobvault-feed', 'jobvault-web'] })
    expect(fake.data.scanning).toBe(false)
    expect(fake.removePermission).not.toHaveBeenCalled()
  })

  it('messages every open tab in parallel, and one failing tab does not stop the others', async () => {
    await startScanning()
    const resolvers: (() => void)[] = []
    fake.sendMessage.mockImplementation(
      (tabId: number) =>
        new Promise<void>((resolve, reject) => {
          resolvers.push(() => (tabId === 1 ? reject(new Error('tab gone')) : resolve()))
        }),
    )
    const stopping = stopScanning()
    // Both tabs are asked before either answer arrives.
    await vi.waitFor(() => expect(fake.sendMessage).toHaveBeenCalledTimes(2))
    expect(resolvers).toHaveLength(2)
    for (const resolve of resolvers) resolve()
    await expect(stopping).resolves.toBeUndefined()
    expect(fake.data.scanning).toBe(false)
  })

  it.each([...WEB_HOST_PERMISSIONS])('turns off when a host permission (%s) is removed', async (origin) => {
    await startScanning()
    await handlePermissionsRemoved({ origins: [origin] })
    expect(fake.sendMessage).toHaveBeenCalledWith(1, { type: 'SCANNING_OFF' })
    expect(fake.unregister).toHaveBeenCalledWith({ ids: ['jobvault-page-ids', 'jobvault-feed', 'jobvault-web'] })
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

  it('adds the web script when the two older scripts are still registered', async () => {
    fake.data.scanning = true
    fake.registered = [
      {
        id: 'jobvault-page-ids',
        matches: [LINKEDIN_ORIGIN],
        js: ['page-ids.js'],
        runAt: 'document_start',
        world: 'MAIN',
        persistAcrossSessions: true,
      },
      {
        id: 'jobvault-feed',
        matches: [LINKEDIN_ORIGIN],
        js: ['feed.js'],
        runAt: 'document_idle',
        world: 'ISOLATED',
        allFrames: false,
        persistAcrossSessions: true,
      },
    ]
    await initScanning()
    const added = fake.register.mock.calls[0]?.[0] as chrome.scripting.RegisteredContentScript[]
    expect(added).toEqual([expect.objectContaining({ id: 'jobvault-web', matches: [...WEB_HOST_PERMISSIONS] })])
    expect(fake.update).not.toHaveBeenCalled()
    expect(fake.registered).toHaveLength(3)
  })

  it('updates a registered script whose definition changed', async () => {
    fake.data.scanning = true
    fake.registered = [
      {
        id: 'jobvault-web',
        matches: ['https://www.linkedin.com/*'],
        js: ['web.js'],
        runAt: 'document_idle',
        world: 'ISOLATED',
        allFrames: false,
        persistAcrossSessions: true,
      },
    ]
    await initScanning()
    expect(fake.update).toHaveBeenCalledTimes(1)
    expect(fake.update).toHaveBeenCalledWith([expect.objectContaining(WEB_SCRIPT)])
    expect(fake.registered.find((entry) => entry.id === 'jobvault-web')).toEqual(
      expect.objectContaining(WEB_SCRIPT),
    )
  })

  it('registers the scripts once when the browser starts it twice at the same time', async () => {
    fake.data.scanning = true
    await expect(Promise.all([initScanning(), initScanning({ openTabs: true })])).resolves.toBeDefined()
    expect(fake.register).toHaveBeenCalledTimes(1)
    expect(fake.registered).toHaveLength(3)
  })

  it('scans LinkedIn and website tabs that are already open after the extension was reloaded, only while scanning is on', async () => {
    await initScanning({ openTabs: true })
    expect(fake.executeScript).not.toHaveBeenCalled()
    fake.data.scanning = true
    await initScanning()
    expect(fake.executeScript).not.toHaveBeenCalled()
    await initScanning({ openTabs: true })
    expect(fake.executeScript).toHaveBeenCalledWith({ target: { tabId: 1 }, files: ['feed.js'] })
    expect(fake.executeScript).toHaveBeenCalledWith({
      target: { tabId: 2, allFrames: true },
      files: ['web.js'],
    })
  })

  it('turns scanning off if the permission is gone and checks both host permissions', async () => {
    fake.data.scanning = true
    fake.registered = [{ id: 'jobvault-feed' } as chrome.scripting.RegisteredContentScript]
    fake.containsPermission.mockResolvedValue(false)
    await initScanning()
    expect(fake.containsPermission).toHaveBeenCalledWith({ origins: [...WEB_HOST_PERMISSIONS] })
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
  it('still turns scanning on and injects the other tabs', async () => {
    fake.executeScript.mockRejectedValueOnce(new Error('The tab was discarded'))
    await expect(startScanning()).resolves.toBeUndefined()
    expect(fake.data.scanning).toBe(true)
    expect(fake.executeScript).toHaveBeenCalledWith({
      target: { tabId: 2, allFrames: true },
      files: ['web.js'],
    })
    expect(isWebScanned('https://example.test/page')).toBe(true)
  })
})

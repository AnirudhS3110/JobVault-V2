import { describe, expect, it, vi } from 'vitest'

describe('manifest', () => {
  it('is an MV3 manifest with the fixed key and exact permissions', async () => {
    vi.resetModules()
    const { createManifest, EXTENSION_KEY } = await import('./manifest')
    const manifest = createManifest('http://localhost:5173')

    expect(manifest.manifest_version).toBe(3)
    expect(manifest.name).toBe('JobVault')
    expect(manifest.key).toBe(EXTENSION_KEY)
    expect(manifest.minimum_chrome_version).toBe('120')
    expect(manifest.permissions).toEqual(['storage', 'activeTab', 'scripting', 'sidePanel'])
    expect(manifest.host_permissions).toEqual(['http://localhost/*', 'https://www.linkedin.com/*'])
    expect(manifest.optional_host_permissions).toBeUndefined()
    // With a popup here, a click on the icon would open that instead of the side panel.
    expect(manifest.action?.default_popup).toBeUndefined()
    expect(manifest.side_panel).toEqual({ default_path: 'panel.html' })
    expect(manifest.background).toEqual({ service_worker: 'background.js', type: 'module' })
    expect(manifest.content_scripts).toBeUndefined()
    expect(manifest.web_accessible_resources).toBeUndefined()
  })

  it('can be spoken to by the pages of JobVault only, not by other websites or extensions', async () => {
    vi.resetModules()
    const { createManifest } = await import('./manifest')
    expect(createManifest('https://jobs.example.org').externally_connectable).toEqual({ matches: ['https://jobs.example.org/*'] })
  })

  it('keeps only the scheme and host of the app address, without a port', async () => {
    vi.resetModules()
    const { createManifest } = await import('./manifest')
    const manifest = createManifest('http://localhost:4000')
    expect(manifest.host_permissions?.[0]).toBe('http://localhost/*')
    const live = createManifest('https://jobs.example.org:8443/app')
    expect(live.host_permissions?.[0]).toBe('https://jobs.example.org/*')
  })

  it('refuses addresses that are neither https nor http localhost', async () => {
    vi.resetModules()
    const { validateAppUrl } = await import('./manifest')
    expect(validateAppUrl('https://jobs.example.org')).toBe('https://jobs.example.org')
    expect(validateAppUrl('http://localhost:5173')).toBe('http://localhost:5173')
    expect(() => validateAppUrl('http://example.org')).toThrow()
    expect(() => validateAppUrl('http://192.168.1.4:5173')).toThrow()
    expect(() => validateAppUrl('ftp://localhost')).toThrow()
    expect(() => validateAppUrl('not a url')).toThrow()
  })

  it('the fixed key gives the agreed extension ID', async () => {
    vi.resetModules()
    const { EXTENSION_ID, EXTENSION_KEY } = await import('./manifest')
    const hash = await crypto.subtle.digest('SHA-256', Uint8Array.from(atob(EXTENSION_KEY), (c) => c.charCodeAt(0)))
    const id = [...new Uint8Array(hash).slice(0, 16)]
      .map((b) => String.fromCharCode(97 + Math.floor(b / 16)) + String.fromCharCode(97 + (b % 16)))
      .join('')
    expect(id).toBe(EXTENSION_ID)
    expect(EXTENSION_ID).toBe('dkbeagedmaoafbmjlfebanbjnopghmdc')
  })
})

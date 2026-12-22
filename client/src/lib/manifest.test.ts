import { describe, expect, it } from 'vitest'
import manifestText from '../../public/manifest.webmanifest?raw'
import indexHtml from '../../index.html?raw'

interface ManifestIcon {
  src: string
  sizes: string
  type: string
  purpose?: string
}

interface Manifest {
  id: string
  name: string
  short_name: string
  start_url: string
  scope: string
  display: string
  background_color: string
  theme_color: string
  icons: ManifestIcon[]
  shortcuts: { name: string; url: string }[]
  share_target: { action: string; method: string; params: Record<string, string> }
}

const publicIcons = new Set(
  Object.keys(import.meta.glob('/public/icons/*.png')).map((path) => path.split('/').pop() ?? path),
)

function iconFile(src: string): string {
  return src.split('/').pop() ?? src
}

describe('the web app manifest and install assets', () => {
  const manifest = JSON.parse(manifestText) as Manifest

  it('is valid JSON with the install and share target fields', () => {
    expect(manifest.id).toBe('/')
    expect(manifest.name).toBe('JobVault')
    expect(manifest.short_name).toBe('JobVault')
    expect(manifest.start_url).toBe('/')
    expect(manifest.scope).toBe('/')
    expect(manifest.display).toBe('standalone')
    expect(manifest.background_color).toBe('#f2f5f3')
    expect(manifest.theme_color).toBe('#f2f5f3')
    expect(manifest.shortcuts).toEqual([expect.objectContaining({ name: 'Add job', url: '/jobs/new' })])
    expect(manifest.share_target).toEqual({
      action: '/share',
      method: 'GET',
      params: { title: 'title', text: 'text', url: 'url' },
    })
  })

  it('lists icon files that exist with the right sizes, including a maskable icon', () => {
    for (const icon of manifest.icons) {
      expect(icon.sizes, icon.src).toMatch(/^(192x192|512x512)$/)
      expect(publicIcons.has(iconFile(icon.src)), icon.src).toBe(true)
      expect(icon.type).toBe('image/png')
    }
    expect(manifest.icons.some((icon) => icon.sizes === '192x192')).toBe(true)
    expect(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.purpose !== 'maskable')).toBe(true)
    expect(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'maskable')).toBe(true)
  })

  it('has the apple touch icon, manifest and mobile meta tags in index.html', () => {
    expect(publicIcons.has('apple-touch-icon.png')).toBe(true)
    expect(indexHtml).toContain('<link rel="manifest" href="/manifest.webmanifest" />')
    expect(indexHtml).toContain('<link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png" />')
    expect(indexHtml).toContain('<meta name="apple-mobile-web-app-title" content="JobVault" />')
    expect(indexHtml).toContain('viewport-fit=cover')
  })
})

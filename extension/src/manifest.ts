export const EXTENSION_ID = 'dkbeagedmaoafbmjlfebanbjnopghmdc'

/** The public manifest key that gives the extension its fixed ID (not a secret). */
export const EXTENSION_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAvAq3Ab/PNXLtGoCYF+P5JoC76z9acrJJJeY4ajzTiE2+0xmxTPRuM9AefpzciJ1Mo7g5BYaKjLs3fDqzgkKn7T0/FMENdpDyD8lampOi0kt6ZBC/48JFhDKq+LbAowuP/1NRc3U8xDNlfd+aL0Gq62N+q62vx2LrSuKTe1fvJPmltIIUcDfv1AcW1RxIEaGxhk84psd3WhzwlM9MaKhDTb/wByi2nprl3qKboSb108wmsv3KcRBeS9uD/XNUmCP69S/hwpyHcrH9reVl8P2udqc/YdZ1Tp3vxSlOj2pDOqGkHPXEX7ZrhF4s8pPy+VYh+xgTq1wHbi06ODClT4jszQIDAQAB'

export const DEFAULT_APP_URL = 'http://localhost:5173'
/** Host permissions that let the extension see which page the person is on. */
export const WEB_HOST_PERMISSIONS = ['https://*/*', 'http://*/*'] as const

/** The JobVault address, without a trailing slash. Only https or http://localhost are allowed at build time. */
export function validateAppUrl(appUrl: string): string {
  let url: URL
  try {
    url = new URL(appUrl)
  } catch {
    throw new Error(`JOBVAULT_URL is not a valid URL: ${appUrl}`)
  }
  if (url.protocol === 'http:') {
    if (url.hostname !== 'localhost') {
      throw new Error(`JOBVAULT_URL must use https, or http://localhost for development: ${appUrl}`)
    }
  } else if (url.protocol !== 'https:') {
    throw new Error(`JOBVAULT_URL must use https, or http://localhost for development: ${appUrl}`)
  }
  const path = url.pathname.replace(/\/+$/, '')
  return `${url.origin}${path}`
}

/** Manifest host permissions ignore ports, so the app address becomes scheme + host only. */
export function appHostPermission(appUrl: string): string {
  const url = new URL(validateAppUrl(appUrl))
  return `${url.protocol}//${url.hostname}/*`
}

export function createManifest(appUrl: string): chrome.runtime.ManifestV3 {
  const app = validateAppUrl(appUrl)
  return {
    manifest_version: 3,
    name: 'JobVault',
    description: 'Collect job posts while you browse and send them to JobVault.',
    version: '0.1.0',
    key: EXTENSION_KEY,
    minimum_chrome_version: '120',
    permissions: ['storage', 'scripting', 'sidePanel'],
    // Given when the extension is loaded, so starting a scan asks nothing.
    host_permissions: [...WEB_HOST_PERMISSIONS],
    // JobVault's own pages may ask whether the extension is installed. No other website or extension can.
    externally_connectable: { matches: [appHostPermission(app)] },
    icons: {
      '192': 'icons/icon-192.png',
      '512': 'icons/icon-512.png',
    },
    action: {
      default_title: 'JobVault',
      default_icon: {
        '192': 'icons/icon-192.png',
        '512': 'icons/icon-512.png',
      },
    },
    side_panel: { default_path: 'panel.html' },
    background: {
      service_worker: 'background.js',
      type: 'module',
    },
  }
}

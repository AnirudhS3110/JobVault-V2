import { describe, expect, it } from 'vitest'
import { isAllowedSender, parseExtensionMessage } from './messages'
import type { CollectedPost } from './types'

const URN = 'urn:li:activity:7300000000000002001'

function post(overrides: Partial<CollectedPost> = {}): CollectedPost {
  return {
    key: `post:${URN}`,
    kind: 'POST',
    url: `https://www.linkedin.com/feed/update/${URN}`,
    linkSource: 'element',
    text: 'We are hiring a data analyst. Role: Data Analyst.',
    cutOff: false,
    author: 'Asha Rao',
    title: null,
    company: null,
    location: null,
    audience: 'UNKNOWN',
    collectedAt: 1_700_000_000_000,
    ...overrides,
  }
}

const stats = {
  seen: 1,
  hiring: 1,
  jobs: 0,
  cutOff: 0,
  links: { element: 1, comment: 0, address: 0, 'page-data': 0, none: 0 },
  audience: { PUBLIC: 0, LIMITED: 0, UNKNOWN: 1 },
  grew: [],
}

describe('parseExtensionMessage', () => {
  it('accepts valid messages of each kind', () => {
    expect(parseExtensionMessage({ type: 'GET_STATE', tabId: 7 })).toEqual({ type: 'GET_STATE', tabId: 7 })
    expect(parseExtensionMessage({ type: 'SET_SCANNING', on: true })).toEqual({ type: 'SET_SCANNING', on: true })
    expect(parseExtensionMessage({ type: 'SEND_POSTS', keys: ['a'] })).toEqual({ type: 'SEND_POSTS', keys: ['a'] })
    expect(parseExtensionMessage({ type: 'CLEAR_LIST' })).toEqual({ type: 'CLEAR_LIST' })
    expect(parseExtensionMessage({ type: 'CLEAR_LIST', keys: ['a'] })).toEqual({ type: 'CLEAR_LIST', keys: ['a'] })
    expect(parseExtensionMessage({ type: 'CLEAR_LIST', keys: [1] })).toBeNull()
    expect(parseExtensionMessage({ type: 'REMOVE_POST', key: 'a' })).toEqual({ type: 'REMOVE_POST', key: 'a' })
    expect(parseExtensionMessage({ type: 'REMOVE_POST', key: '' })).toBeNull()
    expect(parseExtensionMessage({ type: 'REMOVE_POST' })).toBeNull()
    expect(parseExtensionMessage({ type: 'ADD_PAGE', page: { url: 'https://example.test/a', title: 'A' } })).toEqual({
      type: 'ADD_PAGE',
      page: { url: 'https://example.test/a', title: 'A' },
    })
    expect(
      parseExtensionMessage({ type: 'REPORT_POSTS', posts: [post()], stats, cardCount: 1 }),
    ).toMatchObject({ type: 'REPORT_POSTS', cardCount: 1 })
    expect(parseExtensionMessage({ type: 'SCANNING_OFF' })).toEqual({ type: 'SCANNING_OFF' })
    expect(parseExtensionMessage({ type: 'SHOW_AGAIN', tabId: 7 })).toEqual({ type: 'SHOW_AGAIN', tabId: 7 })
  })

  it('rejects SHOW_AGAIN with a bad tabId', () => {
    expect(parseExtensionMessage({ type: 'SHOW_AGAIN' })).toBeNull()
    expect(parseExtensionMessage({ type: 'SHOW_AGAIN', tabId: -1 })).toBeNull()
    expect(parseExtensionMessage({ type: 'SHOW_AGAIN', tabId: 1.5 })).toBeNull()
    expect(parseExtensionMessage({ type: 'SHOW_AGAIN', tabId: '7' })).toBeNull()
  })

  it('accepts JOB and POST collected from any website with a page key', () => {
    const prefix = 'https://jobs.example.com/'
    const url = `${prefix}${'a'.repeat(2048 - prefix.length)}`
    expect(
      parseExtensionMessage({
        type: 'REPORT_POSTS',
        posts: [
          post({ key: 'page:https://www.naukri.com/job/1', kind: 'JOB', url: 'https://www.naukri.com/job/1' }),
          post({ key: 'page:https://x.com/asha/status/1', url: 'https://x.com/asha/status/1' }),
          post({ key: `page:${url}`, url }),
        ],
        stats,
        cardCount: 3,
      }),
    ).toMatchObject({ type: 'REPORT_POSTS', cardCount: 3 })
  })

  it('rejects malformed messages and unknown types', () => {
    expect(parseExtensionMessage(null)).toBeNull()
    expect(parseExtensionMessage({})).toBeNull()
    expect(parseExtensionMessage({ type: 'NOPE' })).toBeNull()
    expect(parseExtensionMessage({ type: 'SET_SCANNING', on: 'yes' })).toBeNull()
    expect(parseExtensionMessage({ type: 'GET_STATE', tabId: -1 })).toBeNull()
    expect(parseExtensionMessage({ type: 'SEND_POSTS', keys: [1] })).toBeNull()
    expect(parseExtensionMessage({ type: 'ADD_PAGE', page: { url: 1, title: 'A' } })).toBeNull()
    expect(parseExtensionMessage({ type: 'REPORT_POSTS', posts: [{ key: 'x' }], stats, cardCount: 1 })).toBeNull()
    expect(
      parseExtensionMessage({
        type: 'REPORT_POSTS',
        posts: [post({ text: 'a'.repeat(20_001) })],
        stats,
        cardCount: 1,
      }),
    ).toBeNull()
    expect(
      parseExtensionMessage({
        type: 'REPORT_POSTS',
        posts: [post()],
        stats: { ...stats, links: { element: 1 } },
        cardCount: 1,
      }),
    ).toBeNull()
  })
})

describe('isAllowedSender', () => {
  const extensionId = 'dkbeagedmaoafbmjlfebanbjnopghmdc'

  it('accepts panel messages from the extension itself and content reports from a tab', () => {
    expect(isAllowedSender({ type: 'GET_STATE', tabId: null }, { id: extensionId }, extensionId)).toBe(true)
    expect(isAllowedSender({ type: 'CLEAR_LIST' }, { id: extensionId }, extensionId)).toBe(true)
    expect(
      isAllowedSender(
        { type: 'REPORT_POSTS', posts: [post()], stats, cardCount: 1 },
        { id: extensionId, tab: { id: 3 }, url: 'https://www.linkedin.com/feed/foryou/' },
        extensionId,
      ),
    ).toBe(true)
    expect(
      isAllowedSender(
        { type: 'GET_STATE', tabId: 1 },
        { id: extensionId, tab: { id: 4 }, url: `chrome-extension://${extensionId}/panel.html` },
        extensionId,
      ),
    ).toBe(true)
  })

  it('accepts SHOW_AGAIN only from the panel, not from a content script or website', () => {
    const message = { type: 'SHOW_AGAIN' as const, tabId: 7 }
    expect(
      isAllowedSender(message, { id: extensionId, url: `chrome-extension://${extensionId}/panel.html` }, extensionId),
    ).toBe(true)
    expect(isAllowedSender(message, { id: extensionId, tab: { id: 3 }, url: 'https://example.com/' }, extensionId)).toBe(false)
    expect(isAllowedSender(message, { id: extensionId, url: 'https://example.com/' }, extensionId)).toBe(false)
  })

  it('rejects other extensions, missing senders and content scripts sending anything else', () => {
    expect(
      isAllowedSender({ type: 'REMOVE_POST', key: 'a' }, { id: extensionId, tab: { id: 3 }, url: 'https://www.linkedin.com/' }, extensionId),
    ).toBe(false)
    expect(isAllowedSender({ type: 'CLEAR_LIST' }, { id: 'someoneelse' }, extensionId)).toBe(false)
    expect(isAllowedSender({ type: 'CLEAR_LIST' }, {}, extensionId)).toBe(false)
    expect(
      isAllowedSender({ type: 'CLEAR_LIST' }, { id: extensionId, tab: { id: 3 }, url: 'https://www.linkedin.com/' }, extensionId),
    ).toBe(false)
    expect(
      isAllowedSender({ type: 'SEND_POSTS', keys: [] }, { id: extensionId, tab: { id: 3 } }, extensionId),
    ).toBe(false)
    expect(isAllowedSender({ type: 'SCANNING_OFF' }, { id: extensionId }, extensionId)).toBe(false)
  })
})

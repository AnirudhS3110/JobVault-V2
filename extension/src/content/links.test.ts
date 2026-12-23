import { beforeEach, describe, expect, it } from 'vitest'
import { findLink } from './links'

const OWN = 'urn:li:activity:7300000000000000001'
const OTHER = 'urn:li:activity:7300000000000000002'

function card(html: string): Element {
  const host = document.createElement('div')
  host.innerHTML = `<div role="listitem" componentkey="update-card-x">${html}</div>`
  return host.firstElementChild ?? host
}

beforeEach(() => {
  window.history.replaceState({}, '', '/feed/foryou/')
  document.body.innerHTML = ''
})

describe('findLink', () => {
  it('finds the URN on the post element itself', () => {
    const el = card(`<div data-urn="${OWN}"></div>`)
    expect(findLink(el)).toEqual({
      urn: OWN,
      url: `https://www.linkedin.com/feed/update/${OWN}`,
      source: 'element',
      sure: true,
    })
  })

  it('finds a URN in an in-card permalink, for activity, share and ugcPost', () => {
    expect(findLink(card(`<a href="https://www.linkedin.com/feed/update/${OWN}/">see</a>`)).urn).toBe(OWN)
    expect(findLink(card('<a href="/feed/update/urn:li:ugcPost:7300000000000000003/?x=1">see</a>')).urn).toBe(
      'urn:li:ugcPost:7300000000000000003',
    )
    expect(findLink(card('<a href="https://www.linkedin.com/posts/some-slug-share-7300000000000000004-abc">see</a>')).urn).toBe(
      'urn:li:share:7300000000000000004',
    )
  })

  it('reads the ID from a showing comment element', () => {
    const el = card(`<div id="replaceableComment_urn:li:comment:(activity:7300000000000000005,111)">Great role</div>`)
    const link = findLink(el)
    expect(link).toEqual({
      urn: 'urn:li:activity:7300000000000000005',
      url: 'https://www.linkedin.com/feed/update/urn:li:activity:7300000000000000005',
      source: 'comment',
      sure: true,
    })
    expect(findLink(card('<div id="replaceableComment_urn:li:comment:(ugcPost:7300000000000000006,111)"></div>')).urn).toBe(
      'urn:li:ugcPost:7300000000000000006',
    )
  })

  it("uses the page's address on a post's own page", () => {
    window.history.replaceState({}, '', `/feed/update/${OWN}/`)
    const link = findLink(card('<p>We are hiring</p>'))
    expect(link).toEqual({
      urn: OWN,
      url: `https://www.linkedin.com/feed/update/${OWN}`,
      source: 'address',
      sure: true,
    })
  })

  it('asks the in-page reader last and removes its temporary attribute', () => {
    const el = card('<p>We are hiring</p>')
    document.body.append(el)
    const listener = (event: Event) => {
      const target = event.target
      if (target instanceof Element) target.setAttribute('data-jobvault-id', `own:${OWN}`)
    }
    document.addEventListener('jobvault:post-id', listener)
    try {
      expect(findLink(el)).toEqual({
        urn: OWN,
        url: `https://www.linkedin.com/feed/update/${OWN}`,
        source: 'page-data',
        sure: true,
      })
      expect(el.hasAttribute('data-jobvault-id')).toBe(false)
    } finally {
      document.removeEventListener('jobvault:post-id', listener)
    }
  })

  it('marks a guessed ID as not sure and drops malformed or non-post URNs', () => {
    const el = card('<p>We are hiring</p>')
    document.body.append(el)
    let value = `guess:${OWN}`
    const listener = (event: Event) => {
      const target = event.target
      if (target instanceof Element) target.setAttribute('data-jobvault-id', value)
    }
    document.addEventListener('jobvault:post-id', listener)
    try {
      expect(findLink(el)).toMatchObject({ urn: OWN, source: 'page-data', sure: false })
      value = 'own:urn:li:comment:123'
      expect(findLink(el)).toEqual({ urn: null, url: null, source: 'none', sure: false })
      expect(el.hasAttribute('data-jobvault-id')).toBe(false)
    } finally {
      document.removeEventListener('jobvault:post-id', listener)
    }
  })

  it('prefers an element link over a comment and the address, and does not ask the reader then', () => {
    window.history.replaceState({}, '', `/feed/update/${OTHER}/`)
    let asked = 0
    const listener = () => {
      asked += 1
    }
    document.addEventListener('jobvault:post-id', listener)
    try {
      const el = card(
        `<div id="replaceableComment_urn:li:comment:(activity:${OTHER},1)"></div>` +
          `<div data-urn="${OWN}"></div>`,
      )
      expect(findLink(el)).toMatchObject({ urn: OWN, source: 'element' })
      expect(asked).toBe(0)
    } finally {
      document.removeEventListener('jobvault:post-id', listener)
    }
  })

  it('returns no link when none is found', () => {
    expect(findLink(card('<p>We are hiring</p>'))).toEqual({ urn: null, url: null, source: 'none', sure: false })
  })
})

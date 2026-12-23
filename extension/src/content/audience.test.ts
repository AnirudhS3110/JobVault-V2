import { describe, expect, it } from 'vitest'
import { readAudience } from './audience'

function card(html: string): Element {
  const host = document.createElement('div')
  host.innerHTML = `<div role="listitem">${html}</div>`
  return host.firstElementChild ?? host
}

describe('readAudience', () => {
  it('reads PUBLIC from "anyone on or off LinkedIn" and visibility labels', () => {
    expect(readAudience(card('<span class="visually-hidden">Anyone on or off LinkedIn</span>'))).toBe('PUBLIC')
    expect(readAudience(card('<div aria-label="Visibility: public"></div>'))).toBe('PUBLIC')
    expect(readAudience(card('<div aria-label="Visibility: global"></div>'))).toBe('PUBLIC')
    expect(readAudience(card('<div title="Visibility: Public"></div>'))).toBe('PUBLIC')
  })

  it('reads PUBLIC from a globe icon id', () => {
    expect(readAudience(card('<svg id="globe-outline-16"></svg>'))).toBe('PUBLIC')
  })

  it('reads LIMITED from connections or group marks', () => {
    expect(readAudience(card('<div aria-label="Visible to connections only"></div>'))).toBe('LIMITED')
    expect(readAudience(card('<span class="visually-hidden">Your connections</span>'))).toBe('LIMITED')
    expect(readAudience(card('<div title="Your network"></div>'))).toBe('LIMITED')
    expect(readAudience(card('<span class="sr-only">Group members</span>'))).toBe('LIMITED')
  })

  it('never reads the post text itself', () => {
    const post = card('<p>Anyone can join our public group. Visibility: public.</p><span>#group members</span>')
    expect(readAudience(post)).toBe('UNKNOWN')
  })

  it('returns UNKNOWN when there is no mark', () => {
    expect(readAudience(card('<p>We are hiring</p>'))).toBe('UNKNOWN')
  })
})

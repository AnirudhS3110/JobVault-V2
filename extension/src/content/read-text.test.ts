import { describe, expect, it } from 'vitest'
import { fitText, readText, stripMoreMarkers } from './read-text'

function el(html: string): Element {
  const host = document.createElement('div')
  host.innerHTML = html
  return host.firstElementChild ?? host
}

describe('readText', () => {
  it('keeps email addresses and phone numbers as written', () => {
    const text = readText(
      el('<div><p>Send your resume to careers@acme-example.test or call +91 98765 43210.</p></div>'),
    )
    expect(text).toContain('careers@acme-example.test')
    expect(text).toContain('+91 98765 43210')
    expect(text).not.toContain('[REDACTED')
  })

  it('reads the full text inside a clamped box, not only the visible lines', () => {
    const text = readText(
      el(
        '<div style="max-height: 2rem; overflow: hidden; display: -webkit-box" class="line-clamp-2">' +
          '<span>We are hiring a platform engineer in Pune. The role owns our billing services and their tests.</span>' +
          '</div>',
      ),
    )
    expect(text).toBe(
      'We are hiring a platform engineer in Pune. The role owns our billing services and their tests.',
    )
  })

  it('removes "…more", "... more" and "See more" labels at the end', () => {
    expect(stripMoreMarkers('Read the rest … more')).toBe('Read the rest')
    expect(stripMoreMarkers('Read the rest... more')).toBe('Read the rest')
    expect(stripMoreMarkers('Read the rest See more')).toBe('Read the rest')
    expect(readText(el('<div><span>Text ends here… more</span></div>'))).toBe('Text ends here')
  })

  it('skips buttons and screen-reader duplicates', () => {
    const text = readText(
      el(
        '<div>' +
          '<span>Ada Lovelace</span>' +
          '<span class="visually-hidden">hashtag#hiring</span>' +
          '<span role="button">see more</span>' +
          '<button>Like</button>' +
          '<p>We are hiring a data engineer.</p>' +
          '</div>',
      ),
    )
    expect(text).toBe('Ada Lovelace\nWe are hiring a data engineer.')
    expect(text).not.toContain('hashtag#')
    expect(text).not.toContain('Like')
    expect(text).not.toContain('see more')
  })

  it('turns <br> and block elements into line breaks and collapses spaces', () => {
    const text = readText(
      el('<div><p>First   line</p><p>Second&nbsp;line</p><div>Third<br>Fourth</div></div>'),
    )
    expect(text).toBe('First line\n\nSecond line\n\nThird\nFourth')
  })
})

describe('fitText', () => {
  it('keeps text up to 20,000 characters', () => {
    const text = 'a'.repeat(20_000)
    expect(fitText(text)).toEqual({ text, cutOff: false })
  })

  it('shortens longer text and marks it cut off', () => {
    const result = fitText('word '.repeat(5_000))
    expect(result.text.length).toBeLessThanOrEqual(20_000)
    expect(result.text.endsWith('…')).toBe(true)
    expect(result.cutOff).toBe(true)
  })

  it('marks text ending in an ellipsis as cut off', () => {
    expect(fitText('We are hiring a designer…')).toEqual({ text: 'We are hiring a designer…', cutOff: true })
    expect(fitText('We are hiring a designer...')).toEqual({ text: 'We are hiring a designer...', cutOff: true })
    expect(fitText('We are hiring a designer.')).toEqual({ text: 'We are hiring a designer.', cutOff: false })
  })
})

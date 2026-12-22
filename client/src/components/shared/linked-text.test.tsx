import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { LinkedText } from '@/components/shared/linked-text'

const hrefs = (text: string) => {
  const { unmount } = render(<LinkedText text={text} />)
  const found = screen.queryAllByRole('link').map((link) => link.getAttribute('href'))
  unmount()
  return found
}

describe('LinkedText', () => {
  it.each([
    ['Apply at https://acme.com/jobs?id=1&x=2.', ['https://acme.com/jobs?id=1&x=2']],
    ['(see www.acme.com/apply)', ['https://www.acme.com/apply']],
    ['Form: forms.gle/AbC123, or http://a.com', ['https://forms.gle/AbC123', 'http://a.com/']],
    ['https://en.wikipedia.org/wiki/C_(language)', ['https://en.wikipedia.org/wiki/C_(language)']],
    ['Node.js/Express and ASP.NET, CI/CD', []],
    ['javascript:alert(1) https://bank.com@evil.com https://', []],
  ])('links the addresses in "%s"', (text, expected) => {
    expect(hrefs(text)).toEqual(expected)
  })

  it('keeps every other character, opens a new tab and never reads HTML', () => {
    const { container } = render(<LinkedText text={'<b>Hi</b>\nGo to https://acme.com.\nBye'} />)
    const link = screen.getByRole('link')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'))
    expect(container.querySelector('b')).toBeNull()
    expect(container.textContent).toBe('<b>Hi</b>\nGo to https://acme.com (opens in a new tab).\nBye')
  })
})

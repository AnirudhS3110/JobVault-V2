import { render, screen, within } from '@testing-library/react'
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

  it('draws emails and known phone numbers as inline copy buttons', () => {
    render(<LinkedText text={'Mail hr@acme.example or call +91 98765 43210.'} phones={['+91 98765 43210']} />)

    expect(screen.getByRole('button', { name: 'Copy hr@acme.example' })).toHaveTextContent('hr@acme.example')
    expect(screen.getByRole('button', { name: 'Copy +91 98765 43210' })).toHaveTextContent('+91 98765 43210')
  })

  it('leaves the full stop at the end of a sentence outside the copied email', () => {
    const { container } = render(<LinkedText text="Write to hr@acme.example." />)

    const button = screen.getByRole('button', { name: 'Copy hr@acme.example' })
    expect(button.textContent).toBe('hr@acme.example')
    expect(container.textContent).toBe('Write to hr@acme.example.')
  })

  it('does not draw a contact out of a web address', () => {
    render(<LinkedText text="Apply at https://acme.example/jobs/9876543210 or write hr@acme.example." phones={[]} />)

    expect(screen.getByRole('link', { name: /https:\/\/acme\.example\/jobs\/9876543210/ })).toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Copy hr@acme.example' })).toBeInTheDocument()
  })

  it('lets a long email wrap inside running text', () => {
    const long = `${'a'.repeat(230)}@acme.example`
    render(<LinkedText text={`Write to ${long}.`} />)

    const button = screen.getByRole('button', { name: `Copy ${long}` })
    expect(button).toHaveClass('inline')
    expect(within(button).getByText(long)).toHaveClass('wrap-anywhere')
  })
})

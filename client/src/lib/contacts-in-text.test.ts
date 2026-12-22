import { describe, expect, it } from 'vitest'
import { contactsInText } from '@/lib/contacts-in-text'

const found = (text: string, knownPhones: readonly string[] = []) =>
  contactsInText(text, knownPhones).map(({ index, value, kind }) => ({ index, value, kind }))

describe('contactsInText', () => {
  describe('emails', () => {
    it('finds an email address and leaves the full stop that ends the sentence', () => {
      const text = 'Write to careers@acme.example.'
      expect(found(text)).toEqual([{ index: text.indexOf('careers@acme.example'), value: 'careers@acme.example', kind: 'email' }])
    })

    it('finds emails in a sentence, keeping their letter case as shown', () => {
      const text = 'Email HR@Acme.Example or priya.hr+jobs@contoso.example, thanks.'
      expect(found(text)).toEqual([
        { index: text.indexOf('HR@Acme.Example'), value: 'HR@Acme.Example', kind: 'email' },
        { index: text.indexOf('priya.hr+jobs@contoso.example'), value: 'priya.hr+jobs@contoso.example', kind: 'email' },
      ])
    })

    it('does not take an email out of a web address', () => {
      expect(found('https://example.com/contact?email=hr@acme.example')).toEqual([])
    })

    it('does not find text that is not an email address', () => {
      expect(found('Node.js/Express, hr@acme, @acme.example, hr @acme.example')).toEqual([])
    })
  })

  describe('phone numbers', () => {
    it('finds a known phone number exactly as written, even one the patterns would not accept', () => {
      const text = 'Call 9876543 or 020-7946-0958.'
      expect(found(text, ['9876543', '020-7946-0958'])).toEqual([
        { index: text.indexOf('9876543'), value: '9876543', kind: 'phone' },
        { index: text.indexOf('020-7946-0958'), value: '020-7946-0958', kind: 'phone' },
      ])
    })

    it('finds a number with a plus sign and 8 to 15 digits, with separators between digits', () => {
      const text = 'Call +12345678, +1 (415) 555-2671 or +91.98765-43210.'
      expect(found(text)).toEqual([
        { index: text.indexOf('+12345678'), value: '+12345678', kind: 'phone' },
        { index: text.indexOf('+1 (415) 555-2671'), value: '+1 (415) 555-2671', kind: 'phone' },
        { index: text.indexOf('+91.98765-43210'), value: '+91.98765-43210', kind: 'phone' },
      ])
    })

    it('finds an Indian mobile number, optionally after 0 or 91, with spaces, dashes or dots', () => {
      const text = 'Call 9876543210, 98765 43210, 98765-43210, 98765.43210, 098765 43210 or 91 98765 43210.'
      expect(found(text)).toEqual([
        { index: text.indexOf('9876543210'), value: '9876543210', kind: 'phone' },
        { index: text.indexOf('98765 43210'), value: '98765 43210', kind: 'phone' },
        { index: text.indexOf('98765-43210'), value: '98765-43210', kind: 'phone' },
        { index: text.indexOf('98765.43210'), value: '98765.43210', kind: 'phone' },
        { index: text.indexOf('098765 43210'), value: '098765 43210', kind: 'phone' },
        { index: text.indexOf('91 98765 43210'), value: '91 98765 43210', kind: 'phone' },
      ])
    })

    it('finds two numbers separated by a slash as two numbers', () => {
      const text = 'Call 9876543210/9876543211.'
      expect(found(text)).toEqual([
        { index: text.indexOf('9876543210'), value: '9876543210', kind: 'phone' },
        { index: text.indexOf('9876543211'), value: '9876543211', kind: 'phone' },
      ])
    })

    it('does not find year ranges, pay, pin codes, job ids or a longer number', () => {
      expect(found('Years 2024-2025, 2021 - 2024.')).toEqual([])
      expect(found('Pay Rs 9876543210, INR 98 7654 3210, ₹9876543210, $9876543210, Rs. 9876543210.')).toEqual([])
      expect(found('PIN 400001 or 400 001.')).toEqual([])
      expect(found('Job 665f1c2e9b1e8a0012345678 or 000000000000000000000001.')).toEqual([])
      expect(found('Number 98765432109, +1234567890123456.')).toEqual([])
    })

    it('does not find a number inside a word, an email or a web address', () => {
      expect(found('abc9876543210 or 9876543210abc.')).toEqual([])
      expect(found('9876543210@acme.example')).toEqual([
        { index: 0, value: '9876543210@acme.example', kind: 'email' },
      ])
      expect(found('See https://example.com/jobs/9876543210, www.acme.example/9876543210 or example.com/9876543210.')).toEqual([])
      expect(found('https://wa.me/919876543210')).toEqual([])
    })

    it('finds no phone when a known number is part of a longer number, word, email or address', () => {
      expect(found('abc9876543', ['9876543'])).toEqual([])
      expect(found('9876543@acme.example', ['9876543'])).toEqual([
        { index: 0, value: '9876543@acme.example', kind: 'email' },
      ])
      expect(found('https://example.com/9876543', ['9876543'])).toEqual([])
    })
  })

  it('stays fast on long text without spaces', () => {
    const started = performance.now()
    for (const part of ['a', 'a-', 'a.', '9', '!']) contactsInText(part.repeat(20_000 / part.length))
    contactsInText(`a@${'b'.repeat(20_000)}`)
    // Several seconds when the email pattern was retried from every character.
    expect(performance.now() - started).toBeLessThan(1_500)
  })
})

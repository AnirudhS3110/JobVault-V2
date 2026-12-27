import { describe, expect, it } from 'vitest'
import { parseEnv } from '@/lib/env'

describe('parseEnv', () => {
  it('defaults VITE_API_BASE_URL to /api', () => {
    expect(parseEnv({})).toEqual({ apiBaseUrl: '/api', websiteUrl: null })
  })

  it('treats an empty value as unset', () => {
    expect(parseEnv({ VITE_API_BASE_URL: '' }).apiBaseUrl).toBe('/api')
  })

  it.each(['/api', '/backend/api', 'http://localhost:5000/api', 'https://api.example.com/api'])(
    'accepts %s',
    (value) => {
      expect(parseEnv({ VITE_API_BASE_URL: value }).apiBaseUrl).toBe(value)
    },
  )

  it('reads the website address and treats an empty one as unset', () => {
    expect(parseEnv({ VITE_WEBSITE_URL: 'https://jobs.example.com' }).websiteUrl).toBe('https://jobs.example.com')
    expect(parseEnv({ VITE_WEBSITE_URL: '' }).websiteUrl).toBeNull()
    expect(() => parseEnv({ VITE_WEBSITE_URL: 'javascript:alert(1)' })).toThrowError(/VITE_WEBSITE_URL/)
  })

  it('removes a trailing slash', () => {
    expect(parseEnv({ VITE_API_BASE_URL: 'https://api.example.com/api/' }).apiBaseUrl).toBe(
      'https://api.example.com/api',
    )
  })

  it.each(['api', 'localhost:5000/api', 'ftp://example.com/api', '//example.com/api', 'javascript:alert(1)'])(
    'rejects %s with a readable message naming the variable',
    (value) => {
      expect(() => parseEnv({ VITE_API_BASE_URL: value })).toThrowError(/VITE_API_BASE_URL/)
    },
  )
})

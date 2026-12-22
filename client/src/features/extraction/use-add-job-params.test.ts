import { describe, expect, it } from 'vitest'
import { parseAddJobParams } from '@/features/extraction/use-add-job-params'

describe('parseAddJobParams', () => {
  it('fills the link form from a usable link parameter', () => {
    expect(parseAddJobParams(new URLSearchParams('link=https%3A%2F%2Fexample.com%2Fjob'))).toEqual({
      kind: 'link',
      link: 'https://example.com/job',
    })
  })

  it('ignores an unusable link parameter', () => {
    expect(parseAddJobParams(new URLSearchParams('link=javascript%3Aalert(1)'))).toEqual({ kind: 'link', link: '' })
    expect(parseAddJobParams(new URLSearchParams('link=https%3A%2F%2Fuser%3Apass%40example.com%2Fjob'))).toEqual({
      kind: 'link',
      link: '',
    })
  })

  it('does not disturb task or manual mode', () => {
    expect(parseAddJobParams(new URLSearchParams('task=abc&link=https%3A%2F%2Fexample.com%2Fjob'))).toEqual({
      kind: 'task',
      id: 'abc',
    })
    expect(parseAddJobParams(new URLSearchParams('mode=manual&url=https%3A%2F%2Fexample.com%2Fold&link=https%3A%2F%2Fexample.com%2Fnew'))).toEqual({
      kind: 'manual',
      url: 'https://example.com/old',
    })
  })
})

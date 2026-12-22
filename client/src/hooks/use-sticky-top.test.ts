import { describe, expect, it } from 'vitest'
import { stickyTop } from '@/hooks/use-sticky-top'

describe('stickyTop', () => {
  it('sticks an element that fits at the top of the window', () => {
    expect(stickyTop(500, 900)).toBe(24)
  })

  it('lets a taller element scroll until its end is 24 px above the bottom of the window', () => {
    expect(stickyTop(1500, 900)).toBe(-624)
  })
})

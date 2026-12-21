import { describe, expect, it } from 'vitest'
import {
  GOOD_MATCH_MIN,
  STRONG_MATCH_MIN,
  bandForScore,
  groupMatches,
} from '@/features/matches/match-bands'
import { makeMatch } from '@/test/matches-handlers'

describe('match bands', () => {
  it('uses 80 and 60 as the named thresholds', () => {
    expect(STRONG_MATCH_MIN).toBe(80)
    expect(GOOD_MATCH_MIN).toBe(60)
  })

  it.each([
    [100, 'strong'],
    [80, 'strong'],
    [79, 'good'],
    [60, 'good'],
    [59, 'weaker'],
    [0, 'weaker'],
    [null, 'unscored'],
  ] as const)('puts score %s in the %s band', (score, band) => {
    expect(bandForScore(score)).toBe(band)
  })

  it('groups every match once, keeping the order the server sent', () => {
    const strongFirst = makeMatch({ score: 80, job: { title: 'Strong first' } })
    const good = makeMatch({ score: 79, job: { title: 'Good' } })
    const strongSecond = makeMatch({ score: 100, job: { title: 'Strong second' } })
    const weakFirst = makeMatch({ score: 59, job: { title: 'Weak first' } })
    const unscored = makeMatch({ score: null, job: { title: 'Unscored' } })
    const weakSecond = makeMatch({ score: 0, job: { title: 'Weak second' } })
    const goodSecond = makeMatch({ score: 60, job: { title: 'Good second' } })
    const all = [strongFirst, good, strongSecond, weakFirst, unscored, weakSecond, goodSecond]

    const groups = groupMatches(all)

    expect(groups.strong.map((match) => match.job.title)).toEqual(['Strong first', 'Strong second'])
    expect(groups.good.map((match) => match.job.title)).toEqual(['Good', 'Good second'])
    expect(groups.weaker.map((match) => match.job.title)).toEqual(['Weak first', 'Weak second'])
    expect(groups.unscored.map((match) => match.job.title)).toEqual(['Unscored'])
    expect(Object.values(groups).flat()).toHaveLength(all.length)
  })

  it('returns empty groups for an empty list', () => {
    expect(groupMatches([])).toEqual({ strong: [], good: [], weaker: [], unscored: [] })
  })
})

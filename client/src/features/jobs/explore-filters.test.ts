import { describe, expect, it } from 'vitest'
import {
  activeFilterCount,
  parseExploreFilters,
  withFilterValue,
  type ExploreParams,
} from '@/features/jobs/explore-filters'
import { buildExploreSearch, parseExploreParams } from '@/features/jobs/use-explore-params'

describe('Explore filters in the URL', () => {
  it('round-trips every filter under the API names, with repeated keys and no brackets', () => {
    const params: ExploreParams = {
      q: 'backend engineer',
      page: 2,
      department: ['DESIGN', 'SALES'],
      workMode: ['REMOTE', 'HYBRID'],
      site: ['LINKEDIN', 'OTHER'],
      experience: 3,
      location: ['Bengaluru', 'Mumbai'],
      jobType: ['FULL_TIME', 'CONTRACT'],
      salary: ['6-10', '10-15'],
      stipend: ['0-10'],
      duration: [6, 3],
      skill: ['C++', 'C#', 'R&D', 'a,b', 'Node.js'],
      postedWithin: '7',
      openOnly: true,
      sort: 'closing',
    }

    const search = buildExploreSearch(params)

    expect(search.toString()).not.toContain('[')
    expect(search.toString()).not.toContain('%5B')
    expect(search.getAll('department')).toEqual(['DESIGN', 'SALES'])
    expect(parseExploreParams(new URLSearchParams(search.toString()))).toEqual(params)
  })

  it('keeps skill names with +, #, & and commas exact', () => {
    const search = buildExploreSearch({
      q: '',
      page: 1,
      skill: ['C++', 'C#', 'R&D', 'a,b'],
    })

    expect(new URLSearchParams(search.toString()).getAll('skill')).toEqual(['C++', 'C#', 'R&D', 'a,b'])
    expect(parseExploreFilters(search).skill).toEqual(['C++', 'C#', 'R&D', 'a,b'])
  })

  it('drops values the client does not know instead of sending them', () => {
    const raw = new URLSearchParams()
    raw.set('q', '  hello  ')
    raw.set('page', 'abc')
    raw.append('department', 'NOPE')
    raw.append('department', 'DESIGN')
    raw.append('workMode', 'ONSITE')
    raw.append('workMode', 'MOON')
    raw.append('site', 'NOPE')
    raw.append('site', 'LINKEDIN')
    raw.append('location', '')
    raw.append('location', 'x'.repeat(81))
    raw.append('location', ' Pune ')
    raw.set('experience', '21')
    raw.append('jobType', 'INTERN')
    raw.append('jobType', 'FULL_TIME')
    raw.append('salary', '99')
    raw.append('stipend', 'X')
    raw.append('duration', '0')
    raw.append('duration', '13')
    raw.append('duration', '6')
    raw.append('duration', 'abc')
    raw.append('skill', '')
    raw.append('skill', 'x'.repeat(51))
    raw.append('skill', 'C++')
    raw.append('skill', 'c++')
    raw.set('postedWithin', '2')
    raw.set('openOnly', 'maybe')
    raw.set('sort', 'oldest')

    expect(parseExploreParams(raw)).toEqual({
      q: 'hello',
      page: 1,
      department: ['DESIGN'],
      workMode: ['ONSITE'],
      site: ['LINKEDIN'],
      location: ['Pune'],
      jobType: ['FULL_TIME'],
      duration: [6],
      skill: ['C++'],
    })
  })

  it('keeps 0 years, and treats an absent page or unknown page as page 1', () => {
    expect(parseExploreParams(new URLSearchParams('experience=0'))).toEqual({ q: '', page: 1, experience: 0 })
    expect(parseExploreParams(new URLSearchParams('page=0')).page).toBe(1)
    expect(parseExploreParams(new URLSearchParams('page=-2')).page).toBe(1)
    expect(parseExploreParams(new URLSearchParams('page=1.5')).page).toBe(1)
  })

  it('counts applied values, not the sort choice', () => {
    expect(
      activeFilterCount({
        department: ['DESIGN', 'SALES'],
        location: ['Pune'],
        experience: 0,
        postedWithin: '7',
        openOnly: true,
        sort: 'closing',
      }),
    ).toBe(6)
    expect(activeFilterCount({ sort: 'closing' })).toBe(0)
    expect(activeFilterCount({ site: ['LINKEDIN', 'NAUKRI'] })).toBe(2)
  })

  it('adds and removes values, leaving out an emptied list', () => {
    expect(withFilterValue(undefined, 'DESIGN', true)).toEqual(['DESIGN'])
    expect(withFilterValue(['DESIGN'], 'SALES', true)).toEqual(['DESIGN', 'SALES'])
    expect(withFilterValue(['DESIGN', 'SALES'], 'DESIGN', false)).toEqual(['SALES'])
    expect(withFilterValue(['DESIGN'], 'DESIGN', false)).toBeUndefined()
    // A shared link may spell a skill in another letter case than the option on screen.
    expect(withFilterValue(['react'], 'React', false)).toBeUndefined()
    expect(withFilterValue(['react'], 'React', true)).toEqual(['react'])
  })
})

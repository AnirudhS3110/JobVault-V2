import { describe, expect, it } from 'vitest'
import type { StoredPost } from '../messages'
import { rolesOf } from './roles'

let next = 0
function post(overrides: Partial<StoredPost>): StoredPost {
  next += 1
  return {
    key: `k${next}`, kind: 'JOB', url: null, linkSource: 'none', text: '', cutOff: false, author: null, title: null,
    company: null, location: null, audience: 'UNKNOWN', collectedAt: next, problem: null, ...overrides,
  }
}

describe('rolesOf', () => {
  it.each<[string, string[]]>([
    ['Senior Backend Engineer', ['Software Developer']],
    ['SDE 2', ['Software Developer']],
    ['.NET Developer', ['Software Developer']],
    ['Software Intern', ['Software Developer']],
    ['Machine Learning Engineer', ['AI/ML']],
    ['AI/ML Intern', ['AI/ML']],
    ['Research Engineer, Interpretability', ['AI/ML']],
    ['Engineering Manager', ['Software Developer']],
    ['Lead Communication Designer', ['Design']],
    ['Account Management Associate', ['Sales']],
    ['Data Scientist', ['AI/ML', 'Data']],
    ['Data Analyst', ['Data']],
    ['Site Reliability Engineer', ['DevOps & Cloud']],
    ['Software Test Engineer', ['Testing']],
    ['SOC Analyst', ['Cyber Security']],
    ['Embedded Systems Engineer', ['Hardware']],
    ['Product Designer', ['Design']],
    ['Product Manager', ['Product & Project']],
    ['Digital Marketing', ['Marketing']],
    ['Business Development Executive (BDE)', ['Sales']],
    ['HR Executive', ['HR']],
    ['Chief Compliance Officer', ['Finance']],
    ['Chef de Partie', ['Others']],
    ['Email Campaigner', ['Others']],
  ])('%s', (title, roles) => {
    expect(rolesOf(post({ title, text: 'You work with AI engineers and the sales manager.' }))).toEqual(roles)
  })

  it('reads the roles of a post from its text, and not from its skills or addresses', () => {
    const text = 'We are hiring!\nRole: Python Backend Developer and AI/ML Engineer\nSkills: AWS, testing, sales tools\nSend it to hr@acme.test'
    expect(rolesOf(post({ kind: 'POST', text }))).toEqual(['Software Developer', 'AI/ML'])
    expect(rolesOf(post({ kind: 'POST', text: 'We are hiring! Send your CV.' }))).toEqual(['Others'])
  })

  it('reads the roles of a company page from its text, not from its title', () => {
    expect(rolesOf(post({ kind: 'PAGE', title: 'Careers in software', text: 'We need a Graphic Designer.' }))).toEqual(['Design'])
  })
})

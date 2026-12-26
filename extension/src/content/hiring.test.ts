import { describe, expect, it } from 'vitest'
import { isHiringPost } from './hiring'

describe('isHiringPost', () => {
  it('recognises a hiring post with emoji labels', () => {
    expect(
      isHiringPost(
        '🚀 We’re hiring!\n💼 Role: Frontend Engineer\n📍 Location: Pune (Hybrid)\n📩 Apply here: https://apply.example.test/fe',
      ),
    ).toBe(true)
  })

  it('normalises mathematical bold letters before matching', () => {
    const bold = '𝗪𝗲 𝗮𝗿𝗲 𝗵𝗶𝗿𝗶𝗻𝗴 𝗮 𝗥𝗲𝗮𝗰𝘁 𝗱𝗲𝘃𝗲𝗹𝗼𝗽𝗲𝗿!\n𝗦𝗲𝗻𝗱 𝘆𝗼𝘂𝗿 𝗿𝗲𝘀𝘂𝗺𝗲 𝘁𝗼 𝗷𝗼𝗶𝗻@𝗲𝘅𝗮𝗺𝗽𝗹𝗲.𝘁𝗲𝘀𝘁'
    expect(isHiringPost(bold)).toBe(true)
  })

  it('recognises an online assessment post with Role and Last Date', () => {
    expect(
      isHiringPost(
        'Hiring alert for final-year students.\nRole: Associate Data Analyst\nLast Date: 30 February\nRegister before the assessment opens.',
      ),
    ).toBe(true)
  })

  it('rejects an open-to-work post even when it uses #hiring', () => {
    expect(
      isHiringPost(
        '#OpenToWork\nI am actively looking for a new role in product design.\n#hiring #jobs',
      ),
    ).toBe(false)
  })

  it('rejects news about students who got offers', () => {
    expect(
      isHiringPost(
        'Six of our students received offers this month from three companies. Congratulations to the whole batch!',
      ),
    ).toBe(false)
  })

  it('rejects a post about a techie and an advertisement for a course', () => {
    expect(
      isHiringPost(
        'I rewrote my personal site in plain HTML and CSS this weekend. It loads in under 40 kB and needs no build step.',
      ),
    ).toBe(false)
    expect(
      isHiringPost(
        'Learn React in 30 days at Sunrise Academy. Small batches, recorded classes and a certificate at the end. Visit our site to enrol.',
      ),
    ).toBe(false)
  })

  it('needs at least two signs', () => {
    expect(isHiringPost('We are hiring a designer.')).toBe(false)
  })

  it.each([
    [
      'company, "hiring" and role without a verb',
      "Example Bank hiring Software Engineer\nSalary : ₹17.2 – 41.8 LPA\nBangalore (Hybrid) | Freshers welcome.\n\n#candidates with 0–2 years of experience and a Bachelor's degree. Strong proficiency in #Java.\nhttps://lnkd.in/example",
    ],
    ['only a role and a link', 'Example Labs hiring Java Developer\nhttps://lnkd.in/example'],
    ['only a role and an address', 'Hiring React developers in Pune. Write to jobs@example.test'],
    ['years of experience in a sentence', 'Example Soft hiring QA Engineer with 2+ years of experience, Chennai'],
    ['pay without a label', 'Example Pay is hiring interns. 12 LPA after conversion.'],
    ['looking for a role', "We're looking for a Backend Engineer to join us in Hyderabad. DM me if interested."],
    ['off-campus drive', 'Example Tech Off Campus Drive 2026\nFreshers can apply\nhttps://lnkd.in/example'],
    ['walk-in', 'Walk-in interview on Saturday for support associates.\nExperience: 0-1 year'],
    ['job alert', 'Job alert! Data Analyst at Example Co, 2025 and 2026 batch. Link in the comments.'],
    ['dash after the word', 'Hiring - Python Developer\nNotice period up to 30 days, remote'],
  ])('recognises: %s', (_name, text) => {
    expect(isHiringPost(text)).toBe(true)
  })

  it.each([
    ['advice about hiring managers', 'Hiring managers skim an engineer resume in 6 seconds. I have 10 years of experience. Read more: https://example.test/tips'],
    ['an opinion about hiring', 'Hiring is broken. Companies ask freshers for 5 years of experience and then wonder why nobody stays.'],
    ['news that a company stopped', 'Example Corp stopped hiring junior engineers this year. Full story: https://example.test/news'],
    ['a story from an interviewer', 'After hiring 40 engineers in 3 years, this is what I learned. https://example.test/blog'],
    ['a person who looks for work', "I'm looking for a job as a Java developer. 2 years of experience, notice period 30 days. Is anyone hiring developers?"],
    ['a person who starts a job', 'I am starting a new position as Software Engineer at Example Co! 12 LPA was never the goal.'],
    ['placement news', 'Batch of 2027: six students got offers for the role of Software Engineer with 3 years of support. https://example.test/news'],
    ['a course', 'Become a data analyst in 90 days. Freshers and people with 2 years of experience join every week. https://example.test/course'],
  ])('rejects: %s', (_name, text) => {
    expect(isHiringPost(text)).toBe(false)
  })
})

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
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createScanner, type Scanner } from './scanner'
import type { CollectedPost, ScanStats } from '../types'

const U1 = 'urn:li:activity:7300000000000001001'
const U2 = 'urn:li:activity:7300000000000001002'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(check: () => boolean, timeout = 2000): Promise<void> {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > timeout) throw new Error('waitFor timed out')
    await sleep(20)
  }
}

function card(options: {
  token: string
  author: string
  body: string
  urn?: string
  audience?: string
  extra?: string
  guess?: string
}): string {
  return `
    <div role="listitem" componentkey="update-card-focus${options.token}FeedType_MAIN_FEED_RELEVANCE" ${options.guess ? `data-guess="${options.guess}"` : ''}>
      <button aria-label="Hide post by ${options.author}"></button>
      ${options.audience ?? ''}
      ${options.urn ? `<div data-urn="${options.urn}"></div>` : ''}
      <div data-testid="expandable-text-box"><span>${options.body}</span></div>
      ${options.extra ?? ''}
    </div>`
}

function feed(html: string): void {
  document.body.innerHTML = `<main>${html}</main>`
}

interface Harness {
  scanner: Scanner
  calls: { posts: CollectedPost[]; stats: ScanStats }[]
  posts: () => CollectedPost[]
  stats: () => ScanStats
}

function startScanner(): Harness {
  const calls: { posts: CollectedPost[]; stats: ScanStats }[] = []
  const scanner = createScanner({
    root: document,
    onPosts: (posts, stats) => {
      calls.push({ posts, stats })
    },
  })
  scanner.start()
  return {
    scanner,
    calls,
    posts: () => calls.flatMap((call) => call.posts),
    stats: () => {
      const last = calls[calls.length - 1]
      if (!last) throw new Error('scanner never reported')
      return last.stats
    },
  }
}

let scanners: Scanner[] = []

function start(): Harness {
  const harness = startScanner()
  scanners.push(harness.scanner)
  return harness
}

beforeEach(() => {
  document.body.innerHTML = ''
  document.head.innerHTML = ''
  window.history.replaceState({}, '', '/feed/foryou/')
  scanners = []
})

afterEach(() => {
  for (const scanner of scanners) scanner.stop()
  document.body.innerHTML = ''
})

describe('createScanner on the feed', () => {
  it('collects hiring posts and attached jobs, leaving out job seekers, news and the jobs box', async () => {
    feed(`
      ${card({
        token: 'A',
        author: 'Asha Rao',
        urn: U1,
        audience: '<span class="visually-hidden">Anyone on or off LinkedIn</span>',
        body: 'We are hiring a React developer with two years of experience. Send your resume to asha@example.test.',
      })}
      ${card({
        token: 'B',
        author: 'Ravi Kumar',
        body: 'We are hiring a data analyst. Role: Data Analyst.',
      })}
      ${card({
        token: 'C',
        author: 'Meera Nair',
        urn: 'urn:li:activity:7300000000000001003',
        body: '#OpenToWork\nI am actively looking for a new role in product design.\n#hiring #jobs',
      })}
      ${card({
        token: 'D',
        author: 'Campus Desk',
        urn: 'urn:li:activity:7300000000000001004',
        body: 'Six of our students received offers this month from three companies. Congratulations to the whole batch!',
      })}
      ${card({
        token: 'E',
        author: 'Vikram Shah',
        urn: 'urn:li:activity:7300000000000001005',
        extra: '<a href="https://www.linkedin.com/jobs/view/900001/?ref=feed">View job</a>',
        body: 'We are hiring a backend engineer. Role: Node.js developer.',
      })}
      <div data-testid="JobsHomeFeedModuleListCollection">
        ${card({
          token: 'F',
          author: 'Jobs Box',
          body: 'Jobs recommended for you. We are hiring a sales manager. Apply here: https://apply.example.test/sales',
        })}
      </div>
    `)
    const harness = start()
    await sleep(350)
    const posts = harness.posts()
    expect(posts).toHaveLength(3)

    const first = posts.find((post) => post.key === `post:${U1}`)
    expect(first).toMatchObject({
      kind: 'POST',
      url: `https://www.linkedin.com/feed/update/${U1}`,
      linkSource: 'element',
      author: 'Asha Rao',
      audience: 'PUBLIC',
      cutOff: false,
    })
    expect(first?.text).toContain('asha@example.test')

    const second = posts.find((post) => post.kind === 'POST' && post.key !== `post:${U1}`)
    expect(second?.url).toBeNull()
    expect(second?.linkSource).toBe('none')
    expect(second?.key).toMatch(/^text:[0-9a-z]+$/)
    expect(second?.text).toContain('data analyst')

    const job = posts.find((post) => post.kind === 'JOB')
    expect(job).toMatchObject({
      key: 'job:900001',
      url: 'https://www.linkedin.com/jobs/view/900001/',
      linkSource: 'element',
      cutOff: true,
    })
    expect(job?.text).toContain('backend engineer')

    const stats = harness.stats()
    expect(stats).toMatchObject({ seen: 5, hiring: 2, jobs: 1, cutOff: 1 })
    expect(stats.links).toEqual({ element: 2, comment: 0, address: 0, 'page-data': 0, none: 1 })
    expect(stats.audience).toEqual({ PUBLIC: 1, LIMITED: 0, UNKNOWN: 2 })
    expect(stats.grew).toEqual([])
    expect(harness.scanner.cardCount()).toBe(5)
  })

  it('reads the older feed markup as a fallback', async () => {
    feed(`
      <div class="feed-shared-update-v2" data-urn="${U1}">
        <div class="feed-shared-update-v2__commentary">We are hiring a Python developer. Apply here: https://apply.example.test/py</div>
      </div>
    `)
    const harness = start()
    await sleep(300)
    expect(harness.posts()).toHaveLength(1)
    expect(harness.posts()[0]).toMatchObject({
      key: `post:${U1}`,
      url: `https://www.linkedin.com/feed/update/${U1}`,
      linkSource: 'element',
    })
  })

  it('treats a reused element as a new post and skips unchanged cards', async () => {
    feed(
      card({
        token: 'A',
        author: 'Asha Rao',
        urn: U1,
        body: 'We are hiring a React developer. Apply here: https://apply.example.test/fe',
      }),
    )
    const harness = start()
    await sleep(350)
    expect(harness.posts()).toHaveLength(1)

    // An unrelated mutation does not re-send the unchanged card.
    const extra = document.createElement('div')
    extra.textContent = 'sidebar text'
    document.body.append(extra)
    await sleep(300)
    expect(harness.calls.flatMap((call) => call.posts)).toHaveLength(1)

    // The platform reuses the same card element for another post.
    const element = document.querySelector('[role="listitem"]') as Element
    element.innerHTML = `
      <button aria-label="Hide post by Ravi Kumar"></button>
      <div data-urn="${U2}"></div>
      <div data-testid="expandable-text-box"><span>We are hiring a data analyst. Role: Data Analyst.</span></div>
    `
    await waitFor(() => harness.posts().length === 2)
    const reused = harness.posts()[1]
    expect(reused).toMatchObject({
      key: `post:${U2}`,
      url: `https://www.linkedin.com/feed/update/${U2}`,
      author: 'Ravi Kumar',
    })
    expect(reused?.text).toContain('data analyst')
  })

  it('sends a grown post again with the same key and records it', async () => {
    const shortBody = 'We are hiring a React developer. Apply here: https://apply.example.test/fe'
    feed(card({ token: 'A', author: 'Asha Rao', urn: U1, body: shortBody }))
    const harness = start()
    await sleep(300)
    expect(harness.posts()).toHaveLength(1)
    const firstLength = harness.posts()[0]?.text.length ?? 0

    const textBox = document.querySelector('[data-testid="expandable-text-box"] span') as Element
    textBox.textContent = `${shortBody} We interview in two rounds and offer remote work across India.`
    await waitFor(() => harness.posts().length === 2)
    const grown = harness.posts()[1]
    expect(grown?.key).toBe(`post:${U1}`)
    expect(grown?.text).toContain('remote work')
    const after = grown?.text.length ?? 0
    expect(harness.stats().grew).toEqual([{ before: firstLength, after }])

    // A small change (20 characters or fewer) is not sent again.
    textBox.textContent = `${grown?.text} plus a tiny note.`
    await sleep(350)
    expect(harness.calls.flatMap((call) => call.posts)).toHaveLength(2)
  })

  it('drops a guessed ID that already belongs to a post with other text', async () => {
    feed(`
      ${card({
        token: 'A',
        author: 'Asha Rao',
        guess: U1,
        body: 'We are hiring a React developer. Apply here: https://apply.example.test/fe',
      })}
      ${card({
        token: 'B',
        author: 'Ravi Kumar',
        guess: U1,
        body: 'We are hiring a data analyst. Role: Data Analyst.',
      })}
    `)
    const listener = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      const guess = target.getAttribute('data-guess')
      if (guess) target.setAttribute('data-jobvault-id', `guess:${guess}`)
    }
    document.addEventListener('jobvault:post-id', listener)
    try {
      const harness = start()
      await sleep(350)
      const posts = harness.posts()
      expect(posts).toHaveLength(2)
      const first = posts.find((post) => post.text.includes('React'))
      const second = posts.find((post) => post.text.includes('data analyst'))
      expect(first?.key).toBe(`post:${U1}`)
      expect(first?.url).toBe(`https://www.linkedin.com/feed/update/${U1}`)
      expect(second?.url).toBeNull()
      expect(second?.linkSource).toBe('none')
      expect(second?.key).toMatch(/^text:[0-9a-z]+$/)
      expect(document.querySelectorAll('[data-jobvault-id]')).toHaveLength(0)
    } finally {
      document.removeEventListener('jobvault:post-id', listener)
    }
  })

  it('drops a guessed ID owned by a post that had a link on its element', async () => {
    feed(`
      ${card({
        token: 'A',
        author: 'Asha Rao',
        urn: U1,
        body: 'We are hiring a React developer. Apply here: https://apply.example.test/fe',
      })}
      ${card({
        token: 'B',
        author: 'Ravi Kumar',
        guess: U1,
        body: 'We are hiring a data analyst. Role: Data Analyst.',
      })}
    `)
    const listener = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      const guess = target.getAttribute('data-guess')
      if (guess) target.setAttribute('data-jobvault-id', `guess:${guess}`)
    }
    document.addEventListener('jobvault:post-id', listener)
    try {
      const harness = start()
      await sleep(350)
      const second = harness.posts().find((post) => post.text.includes('data analyst'))
      expect(second?.linkSource).toBe('none')
      expect(second?.url).toBeNull()
    } finally {
      document.removeEventListener('jobvault:post-id', listener)
    }
  })

  it('looks up a link only for posts that offer a job', async () => {
    feed(`
      ${card({
        token: 'A',
        author: 'Asha Rao',
        body: 'Six of our students received offers this month from three companies. Congratulations!',
      })}
      ${card({
        token: 'B',
        author: 'Ravi Kumar',
        body: 'We are hiring a data analyst. Role: Data Analyst.',
      })}
    `)
    let asked = 0
    const listener = (event: Event) => {
      asked += 1
      const target = event.target
      if (target instanceof Element) target.setAttribute('data-jobvault-id', `guess:${U1}`)
    }
    document.addEventListener('jobvault:post-id', listener)
    try {
      start()
      await sleep(350)
      expect(asked).toBe(1)
    } finally {
      document.removeEventListener('jobvault:post-id', listener)
    }
  })

  it("leaves the page's HTML as it was before scanning", async () => {
    feed(
      card({
        token: 'A',
        author: 'Asha Rao',
        guess: U1,
        audience: '<span class="visually-hidden">Anyone on or off LinkedIn</span>',
        body: 'We are hiring a React developer. Apply here: https://apply.example.test/fe',
      }),
    )
    const listener = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      const guess = target.getAttribute('data-guess')
      if (guess) target.setAttribute('data-jobvault-id', `own:${guess}`)
    }
    document.addEventListener('jobvault:post-id', listener)
    try {
      const before = document.documentElement.outerHTML
      const harness = start()
      await sleep(350)
      expect(harness.posts()).toHaveLength(1)
      expect(document.documentElement.outerHTML).toBe(before)
    } finally {
      document.removeEventListener('jobvault:post-id', listener)
    }
  })

  it('stops all work when stopped, and starting twice changes nothing', async () => {
    feed(
      card({
        token: 'A',
        author: 'Asha Rao',
        urn: U1,
        body: 'We are hiring a React developer. Apply here: https://apply.example.test/fe',
      }),
    )
    const harness = startScanner()
    scanners.push(harness.scanner)
    harness.scanner.start()
    await sleep(300)
    expect(harness.posts()).toHaveLength(1)

    harness.scanner.stop()
    harness.scanner.stop()
    const container = document.querySelector('main') as Element
    container.insertAdjacentHTML(
      'beforeend',
      card({
        token: 'B',
        author: 'Ravi Kumar',
        urn: U2,
        body: 'We are hiring a data analyst. Role: Data Analyst.',
      }),
    )
    await sleep(400)
    expect(harness.calls.flatMap((call) => call.posts)).toHaveLength(1)
  })

  it('stops the page address link from being used off a post page', async () => {
    window.history.replaceState({}, '', '/feed/')
    feed(
      card({
        token: 'A',
        author: 'Asha Rao',
        body: 'We are hiring a React developer. Apply here: https://apply.example.test/fe',
      }),
    )
    const harness = start()
    await sleep(300)
    expect(harness.posts()[0]?.linkSource).toBe('none')
  })
})

describe('createScanner in the Jobs section', () => {
  it('collects job cards and the opened job description', async () => {
    window.history.replaceState({}, '', '/jobs/view/4012345678/')
    const description = 'Own the billing platform end to end, from the API to the monthly invoices our customers receive.'
    document.body.innerHTML = `
      <main>
        <ul>
          <li>
            <a href="/jobs/view/4012345678/">
              <div>Staff Platform Engineer</div><div>Acme Cloud</div><div>Pune, India (Hybrid)</div>
            </a>
          </li>
          <li>
            <a href="/jobs/search-results/?currentJobId=4087654321&origin=JOBS_HOME">
              <div>Data Analyst</div><div>Beta Labs</div><div>Remote</div>
            </a>
          </li>
        </ul>
        <section><h2>About the job</h2><p>${description}</p></section>
      </main>
    `
    const harness = start()
    await sleep(300)
    const posts = harness.posts()
    expect(posts).toHaveLength(2)
    const opened = posts.find((post) => post.key === 'job:4012345678')
    expect(opened).toMatchObject({
      kind: 'JOB',
      url: 'https://www.linkedin.com/jobs/view/4012345678/',
      title: 'Staff Platform Engineer',
      company: 'Acme Cloud',
      location: 'Pune, India (Hybrid)',
      text: description,
      linkSource: 'element',
    })
    const other = posts.find((post) => post.key === 'job:4087654321')
    expect(other).toMatchObject({ title: 'Data Analyst', company: 'Beta Labs', location: 'Remote', text: '' })
    expect(harness.stats().jobs).toBe(2)
    expect(harness.scanner.cardCount()).toBe(2)
  })

  it('does not send the same job again when unchanged', async () => {
    window.history.replaceState({}, '', '/jobs/')
    document.body.innerHTML = `
      <ul><li><a href="/jobs/view/4012345678/"><div>Staff Engineer</div><div>Acme</div><div>Pune</div></a></li></ul>
    `
    const harness = start()
    await sleep(300)
    expect(harness.posts()).toHaveLength(1)
    document.body.insertAdjacentHTML('beforeend', '<div>extra</div>')
    await sleep(350)
    expect(harness.calls.flatMap((call) => call.posts)).toHaveLength(1)
    vi.restoreAllMocks()
  })
})

describe('createScanner after the first look', () => {
  it('reports the cards of a feed that loads later, even when none offers a job', async () => {
    feed('')
    const harness = start()
    expect(harness.scanner.cardCount()).toBe(0)
    feed(card({ token: 'L', author: 'Asha Rao', body: 'A quiet walk by the lake this morning.' }))
    await waitFor(() => harness.calls.length > 1)
    expect(harness.scanner.cardCount()).toBe(1)
    expect(harness.stats().seen).toBe(1)
  })

  it('no longer calls a post cut off once the person has opened all of it', async () => {
    const start1 = 'We are hiring a data analyst. Role: Data Analyst. You will build reports'
    feed(card({ token: 'G', author: 'Asha Rao', urn: U1, body: `${start1}…` }))
    const harness = start()
    expect(harness.posts()[0]?.cutOff).toBe(true)
    const span = document.querySelector('[data-testid="expandable-text-box"] span')
    if (span) span.textContent = `${start1} for the finance team, every week and every month.`
    await waitFor(() => harness.posts().length > 1)
    expect(harness.posts()[1]).toMatchObject({ key: `post:${U1}`, cutOff: false })
  })

  it('reads only the cards that changed', async () => {
    feed(
      card({ token: 'A', author: 'Asha Rao', body: 'A quiet walk by the lake.' }) +
        card({ token: 'B', author: 'Ravi Kumar', body: 'My notes from a conference.' }),
    )
    start()
    const boxes = document.querySelectorAll('[data-testid="expandable-text-box"]')
    const untouched = vi.spyOn(boxes[0] as Element, 'firstChild', 'get')
    const span = boxes[1]?.querySelector('span')
    if (span) span.textContent = 'My longer notes from a conference in May.'
    await sleep(400)
    expect(untouched).not.toHaveBeenCalled()
  })
})

describe('createScanner during fast scrolling', () => {
  const offer = (n: number) => `We are hiring engineer number ${n}. Role: Engineer ${n}. Send your resume today.`
  const urn = (n: number) => `urn:li:activity:73000000000000${String(2000 + n)}`

  it('collects posts that are on the page for only a moment', async () => {
    feed('')
    const harness = start()
    const main = document.querySelector('main') as Element
    for (let n = 0; n < 12; n += 1) {
      main.innerHTML = card({ token: `F${n}`, author: 'Asha Rao', urn: urn(n), body: offer(n) })
      await sleep(130)
    }
    await sleep(300)
    expect(new Set(harness.posts().map((post) => post.key)).size).toBe(12)
  })

  it('collects a post without a link that is gone before its link was found', async () => {
    feed('')
    const harness = start()
    await sleep(150)
    const main = document.querySelector('main') as Element
    main.innerHTML = card({ token: 'N', author: 'Asha Rao', body: offer(1) })
    await sleep(60)
    main.innerHTML = ''
    await sleep(400)
    expect(harness.posts()).toHaveLength(1)
    expect(harness.posts()[0]).toMatchObject({ url: null, text: offer(1) })
  })

  it('waits a moment for a link that LinkedIn adds after the text', async () => {
    feed('')
    const harness = start()
    const main = document.querySelector('main') as Element
    main.innerHTML = card({ token: 'L', author: 'Asha Rao', body: offer(2) })
    await sleep(80)
    main.firstElementChild?.insertAdjacentHTML('beforeend', `<div data-urn="${urn(2)}"></div>`)
    await sleep(500)
    expect(harness.posts().map((post) => post.key)).toEqual([`post:${urn(2)}`])
  })
})

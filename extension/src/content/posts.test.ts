import { beforeEach, describe, expect, it } from 'vitest'
import { findFeedCards, readFeedCard } from './posts'

const URN = 'urn:li:activity:7300000000000000010'

function setBody(html: string): void {
  document.body.innerHTML = `<main>${html}</main>`
}

beforeEach(() => {
  document.body.innerHTML = ''
  window.history.replaceState({}, '', '/feed/foryou/')
})

describe('findFeedCards', () => {
  it('finds 2026 componentkey cards and the legacy markup, outermost only', () => {
    setBody(`
      <div role="listitem" componentkey="update-card-focusAFeedType_MAIN_FEED_RELEVANCE">
        <div role="listitem" componentkey="update-card-inner">
          <div data-testid="expandable-text-box"><span>We are hiring a platform engineer. Send your resume to jobs@acme-example.test</span></div>
        </div>
      </div>
      <div class="feed-shared-update-v2">
        <div class="feed-shared-update-v2__commentary">
          <span>We are hiring a data analyst. Apply here: https://apply.example.test/da</span>
        </div>
      </div>
      <div class="occludable-update feed-shared-update-v2">
        <span class="update-components-text">We are hiring a designer. Role: Product Designer</span>
      </div>
    `)
    const cards = findFeedCards(document)
    expect(cards).toHaveLength(3)
    expect(cards.every((card) => card.getAttribute('data-testid') !== 'expandable-text-box')).toBe(true)
  })

  it('does not treat the "Jobs recommended for you" box as a post', () => {
    setBody(`
      <div data-testid="JobsHomeFeedModuleListCollection">
        <div role="listitem" componentkey="update-card-focusX">
          <div data-testid="expandable-text-box"><span>Jobs recommended for you</span></div>
          <a href="/jobs/view/4012345678/">Staff Engineer</a>
        </div>
      </div>
      <div role="listitem" componentkey="update-card-focusY">
        <div data-testid="expandable-text-box"><span>We are hiring a data analyst. Apply here: https://apply.example.test/da</span></div>
      </div>
    `)
    const cards = findFeedCards(document)
    expect(cards).toHaveLength(1)
    expect(cards[0]?.textContent).toContain('data analyst')
  })
})

describe('readFeedCard', () => {
  it('reads text, author from "Hide post by", audience and no author inside the text', () => {
    setBody(`
      <div role="listitem" componentkey="update-card-focusA">
        <button aria-label="Hide post by Asha Rao"><svg></svg></button>
        <span class="visually-hidden">Anyone on or off LinkedIn</span>
        <div data-testid="expandable-text-box">
          <span>We are hiring a React developer with two years of experience. Send your resume to asha@example.test.</span>
        </div>
        <button data-testid="expandable-text-button"><span>…</span><span>more</span></button>
      </div>
    `)
    const card = findFeedCards(document)[0] as Element
    const draft = readFeedCard(card)
    expect(draft).toEqual({
      kind: 'POST',
      text: 'We are hiring a React developer with two years of experience. Send your resume to asha@example.test.',
      author: 'Asha Rao',
      attachedJobId: null,
      audience: 'PUBLIC',
    })
    expect(draft?.text).not.toContain('Asha')
  })

  it('reads the author from "Open control menu for post by" too', () => {
    setBody(`
      <div role="listitem" componentkey="update-card-focusB">
        <button aria-label="Open control menu for post by Ravi Kumar"></button>
        <div data-testid="expandable-text-box"><span>We are hiring a support engineer. Apply now.</span></div>
      </div>
    `)
    expect(readFeedCard(document.querySelector('[role="listitem"]') as Element)?.author).toBe('Ravi Kumar')
  })

  it('collects a feed post with a /jobs/view/ link as a JOB with the post text', () => {
    setBody(`
      <div role="listitem" componentkey="update-card-focusC">
        <div data-testid="expandable-text-box"><span>We are hiring a backend engineer. Role: Node.js developer</span></div>
        <a href="https://www.linkedin.com/jobs/view/4099999999/?ref=feed">View job</a>
      </div>
    `)
    const draft = readFeedCard(document.querySelector('[role="listitem"]') as Element)
    expect(draft).toMatchObject({ kind: 'JOB', attachedJobId: '4099999999', author: null })
  })

  it('falls back to legacy text markup and returns null when there is no text box', () => {
    setBody(`
      <div class="feed-shared-update-v2" data-urn="${URN}">
        <div class="feed-shared-update-v2__commentary">We are hiring a Python developer. Apply here: https://apply.example.test/py</div>
      </div>
      <div role="listitem" componentkey="update-card-focusD"><span>No text box at all</span></div>
    `)
    const [legacy, empty] = findFeedCards(document)
    expect(readFeedCard(legacy as Element)).toMatchObject({
      kind: 'POST',
      text: 'We are hiring a Python developer. Apply here: https://apply.example.test/py',
    })
    expect(readFeedCard(empty as Element)).toBeNull()
  })
})

import { beforeEach, describe, expect, it } from 'vitest'
import { findWebPosts, readWebPost, readWebPosts } from './posts'

const setBody = (html: string) => {
  document.body.innerHTML = html
}

beforeEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  document.title = ''
  window.history.replaceState({}, '', '/')
})

describe('web posts', () => {
  it('reads an X timeline: hiring tweets only, with author and status permalink', () => {
    setBody(`
      <main>
        <article data-testid="tweet">
          <div data-testid="User-Name">
            <a href="https://x.com/asha_rao"><span>Asha Rao</span></a>
            <a href="https://x.com/asha_rao"><span>@asha_rao</span></a>
          </div>
          <div data-testid="tweetText">We are hiring a React developer. Role: Frontend Developer. Apply here: https://acme.test/apply-now</div>
          <a href="https://x.com/asha_rao/status/1900000000000000001"><time>2h</time></a>
          <a href="https://x.com/explore">Explore</a>
        </article>
        <article data-testid="tweet">
          <div data-testid="User-Name"><a href="https://x.com/ravi_k"><span>Ravi Kumar</span></a></div>
          <div data-testid="tweetText">We had a quiet walk by the lake this morning.</div>
          <a href="https://x.com/ravi_k/status/1900000000000000002"><time>3h</time></a>
        </article>
      </main>
    `)
    const elements = findWebPosts(document)
    expect(elements).toHaveLength(2)
    const posts = readWebPosts(document)
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({
      author: 'Asha Rao',
      url: 'https://x.com/asha_rao/status/1900000000000000001',
      linkSource: 'element',
    })
    expect(posts[0]?.text).toContain('React developer')
    expect(posts[0]?.text).not.toContain('Explore')
  })

  it('does not use profile, hashtag, search or home links as a permalink', () => {
    setBody(`
      <main>
        <article data-testid="tweet">
          <div data-testid="User-Name"><a href="/asha_rao"><span>Asha Rao</span></a></div>
          <div data-testid="tweetText">We are hiring a data analyst. Role: Data Analyst.</div>
          <a href="/asha_rao">Profile</a>
          <a href="/hashtag/hiring">#hiring</a>
          <a href="/search?q=jobs">Search</a>
          <a href="/">Home</a>
        </article>
        <article data-testid="tweet">
          <div data-testid="User-Name"><a href="/ravi_k"><span>Ravi Kumar</span></a></div>
          <div data-testid="tweetText">A quiet walk by the lake.</div>
        </article>
      </main>
    `)
    const posts = readWebPosts(document)
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({ url: null, linkSource: 'none', author: 'Asha Rao' })
  })

  it('reads a Reddit shreddit-post with its author and permalink', () => {
    setBody(`
      <main>
        <shreddit-post author="meera_nair" permalink="/r/forhire/comments/abc123/hiring_data_analyst/" post-title="Hiring data analyst">
          <div slot="text-body">We are hiring a data analyst. Role: Data Analyst. Send your resume to meera@example.test.</div>
        </shreddit-post>
      </main>
    `)
    const posts = readWebPosts(document)
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({
      author: 'meera_nair',
      url: new URL('/r/forhire/comments/abc123/hiring_data_analyst/', window.location.href).href,
      linkSource: 'element',
    })
    expect(posts[0]?.text).toContain('data analyst')
  })

  it('reads a Facebook role=article post with a posts permalink', () => {
    setBody(`
      <main>
        <div role="article" class="fb-post">
          <h2><a href="/asha.rao">Asha Rao</a></h2>
          <div data-ad-preview="message">We are hiring a backend engineer. Requirements: two years of experience. Send your CV to asha@example.test.</div>
          <a href="/asha.rao/posts/123456789"><time>1h</time></a>
          <a href="/hashtag/hiring">#hiring</a>
        </div>
      </main>
    `)
    const posts = readWebPosts(document)
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({
      url: new URL('/asha.rao/posts/123456789', window.location.href).href,
      linkSource: 'element',
    })
    expect(posts[0]?.text).toContain('backend engineer')
  })

  it('reads a single blog article using the page address when it has no permalink', () => {
    window.history.replaceState({}, '', '/blog/how-we-hire-engineers')
    document.title = 'How we hire engineers - Acme Blog'
    setBody(`
      <main>
        <article>
          <h1>How we hire engineers</h1>
          <p>We are hiring engineers. Role: Software Engineer. Requirements: three years of experience. Send your CV to jobs@acme.test.</p>
          <a href="/category/careers">Careers</a>
          <a href="/about">About</a>
        </article>
      </main>
    `)
    const posts = readWebPosts(document)
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({
      url: new URL('/blog/how-we-hire-engineers', window.location.href).href,
      linkSource: 'none',
      author: null,
    })
  })

  it('uses a heading link inside an article as its permalink', () => {
    window.history.replaceState({}, '', '/blog')
    document.title = 'Blog - Acme'
    setBody(`
      <main>
        <article>
          <h2><a href="/blog/senior-engineer-role">Senior Engineer</a></h2>
          <p>We are hiring a senior engineer. Role: Engineer. Requirements: five years of experience. Apply here: https://acme.test/apply-now</p>
        </article>
        <article>
          <h2>Office move</h2>
          <p>We moved to a bigger office this month.</p>
        </article>
      </main>
    `)
    const posts = readWebPosts(document)
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({
      url: new URL('/blog/senior-engineer-role', window.location.href).href,
      linkSource: 'element',
    })
  })

  it('collects nothing on a news site, a shop, or a blog article about interviews', () => {
    setBody(`
      <main>
        <article>
          <h2>Six students receive offers</h2>
          <p>Six of our students received offers this month from three companies.</p>
        </article>
        <article>
          <h2>City marathon draws crowds</h2>
          <p>Thousands ran through the city on Sunday morning.</p>
        </article>
      </main>
    `)
    expect(findWebPosts(document)).toHaveLength(2)
    expect(readWebPosts(document)).toEqual([])

    setBody(`
      <main>
        <article class="product-card">
          <h2>Wool sweater</h2>
          <p>Warm wool sweater in three colours. Free delivery.</p>
        </article>
      </main>
    `)
    expect(readWebPosts(document)).toEqual([])

    setBody(`
      <main>
        <article>
          <h1>How to prepare for an interview</h1>
          <p>Interviews can be stressful. These tips from hiring managers help candidates prepare.</p>
        </article>
      </main>
    `)
    expect(readWebPosts(document)).toEqual([])
  })

  it('never treats a post that contains a collected job link as a post', () => {
    window.history.replaceState({}, '', '/feed')
    setBody(`
      <main>
        <article>
          <h1>Senior Engineer</h1>
          <p>We are hiring a senior engineer. Role: Engineer. Requirements: apply now.</p>
          <a href="https://boards.greenhouse.io/acme/jobs/123456">View job</a>
        </article>
      </main>
    `)
    expect(findWebPosts(document)).toHaveLength(1)
    expect(readWebPosts(document)).toEqual([])
  })

  it('keeps outermost posts only and ignores article lists', () => {
    setBody(`
      <main>
        <div role="feed">
          <article class="post">
            <h2>We are hiring a designer</h2>
            <p>Role: Product Designer. Requirements: portfolio and three years of experience.</p>
          </article>
          <article class="post">
            <h2>Second post</h2>
            <p>We are hiring a writer. Role: Content Writer. Apply here: https://acme.test/apply-now</p>
          </article>
        </div>
        <article class="thread">
          <article class="post">
            <h2>Nested hiring post</h2>
            <p>We are hiring an analyst. Role: Data Analyst. Requirements: two years of experience.</p>
          </article>
          <article class="post">
            <h2>Nested quiet post</h2>
            <p>A quiet afternoon in the garden.</p>
          </article>
        </article>
        <article class="quoted">
          <h2>Outer post</h2>
          <p>We are hiring a manager. Role: Engineering Manager. Send your CV to jobs@acme.test.</p>
          <article class="inner"><p>Quoted text that is not a separate post.</p></article>
        </article>
      </main>
    `)
    const elements = findWebPosts(document)
    expect(elements).toHaveLength(5)
    const posts = readWebPosts(document)
    expect(posts).toHaveLength(4)
    expect(posts.filter((post) => post.text.includes('Quoted text')).length).toBe(1)
    expect(posts.some((post) => post.text.includes('Outer post'))).toBe(true)
    expect(posts.some((post) => post.text.includes('Nested quiet post'))).toBe(false)
  })

  it('matches hiring posts with isHiringPost only', () => {
    setBody(`
      <main>
        <article>
          <h1>We are hiring a developer</h1>
          <p>Role: Developer. Requirements: two years of experience. Apply here: https://acme.test/apply-now</p>
        </article>
        <article>
          <h1>Open to work</h1>
          <p>I am actively looking for a new role in design.</p>
        </article>
      </main>
    `)
    const elements = findWebPosts(document)
    expect(elements).toHaveLength(2)
    expect(readWebPost(elements[0] as Element, { root: document, total: 2 })).not.toBeNull()
    expect(readWebPost(elements[1] as Element, { root: document, total: 2 })).toBeNull()
  })
})

import { useId, useState } from 'react'
import type { StoredPost } from '../messages'

/** How much of a post's text is shown before Read more. */
const PREVIEW_LENGTH = 200
const NAME_LENGTH = 80

function firstLine(text: string, max: number): string {
  const single = text.replace(/\s+/g, ' ').trim()
  return single.length > max ? `${single.slice(0, max).trimEnd()}…` : single
}

/** The website of a post that is not from LinkedIn, without www; null for LinkedIn or no address. */
function siteOf(url: string | null): string | null {
  if (!url) return null
  let hostname: string
  try {
    hostname = new URL(url).hostname.toLowerCase()
  } catch {
    return null
  }
  if (
    hostname === 'linkedin.com' ||
    hostname.endsWith('.linkedin.com') ||
    hostname === 'lnkd.in' ||
    hostname.endsWith('.lnkd.in')
  ) {
    return null
  }
  return hostname.replace(/^www\./, '') || null
}

/** What a row shows besides the post's text. Null when the text is all there is. */
function headingOf(post: StoredPost): string | null {
  if (post.kind === 'PAGE') return post.title ? firstLine(post.title, NAME_LENGTH) : null
  if (post.kind === 'POST') return null
  const parts = [post.title, post.company, post.location].filter((part): part is string => Boolean(part))
  if (parts.length > 0) return parts.join(' · ')
  return post.text.trim() ? null : 'Job post'
}

function kindLabelOf(post: StoredPost): string {
  const label = post.kind === 'JOB' ? 'Job' : post.kind === 'PAGE' ? 'Page' : post.author ? `Post by ${post.author}` : 'Post'
  const site = siteOf(post.url)
  return site ? `${label} on ${site}` : label
}

const OPEN_LABEL = { POST: 'Open post', JOB: 'Open job', PAGE: 'Open page' } as const

interface PostRowProps {
  post: StoredPost
  selected: boolean
  disabled: boolean
  onToggle: () => void
  onRemove: () => void
}

/** One collected post: tick it, read all of its text, open it, or remove it from the list. */
export function PostRow({ post, selected, disabled, onToggle, onRemove }: PostRowProps) {
  const [open, setOpen] = useState(false)
  const textId = useId()
  const heading = headingOf(post)
  const name = heading ?? firstLine(post.text, NAME_LENGTH)
  const preview = heading ?? firstLine(post.text, PREVIEW_LENGTH)
  const hasMore = heading === null ? preview.endsWith('…') && preview !== post.text.trim() : post.text.trim() !== ''

  return (
    <li className="post">
      <div className="post-line">
        <label className="post-row">
          <input type="checkbox" aria-label={name} checked={selected} disabled={disabled} onChange={onToggle} />
          <span className="post-body">
            <span className="post-kind">{kindLabelOf(post)}</span>
            {/* The whole text takes the place of its beginning. */}
            {open && heading === null ? null : <span className="post-summary">{preview}</span>}
          </span>
        </label>
        <button
          type="button"
          className="remove"
          aria-label={`Remove ${name}`}
          title="Remove from the list"
          disabled={disabled}
          onClick={onRemove}
        >
          ×
        </button>
      </div>
      <div id={textId} hidden={!open} className="post-text">
        {open ? (
          <>
            <p>{post.text}</p>
            {post.cutOff ? <p className="muted">The text may be incomplete.</p> : null}
          </>
        ) : null}
      </div>
      <div className="post-links">
        {hasMore ? (
          <button
            type="button"
            aria-label={`${open ? 'Read less' : 'Read more'}: ${name}`}
            aria-expanded={open}
            aria-controls={textId}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Read less' : 'Read more'}
          </button>
        ) : null}
        {post.url && /^https?:\/\//i.test(post.url) ? (
          <a href={post.url} target="_blank" rel="noopener noreferrer" aria-label={`${OPEN_LABEL[post.kind]}: ${name}`}>
            {OPEN_LABEL[post.kind]}
          </a>
        ) : null}
      </div>
      {post.problem ? <p className="problem">{post.problem}</p> : null}
    </li>
  )
}

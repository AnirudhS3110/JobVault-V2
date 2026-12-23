import { useId, useState } from 'react'
import type { StoredPost } from '../messages'

const SUMMARY_LENGTH = 80

function firstLine(text: string, max = SUMMARY_LENGTH): string {
  const single = text.replace(/\s+/g, ' ').trim()
  return single.length > max ? `${single.slice(0, max).trimEnd()}…` : single
}

function summaryOf(post: StoredPost): string {
  if (post.kind === 'JOB') {
    const parts = [post.title, post.company, post.location].filter((part): part is string => Boolean(part))
    if (parts.length > 0) return parts.join(' · ')
    return firstLine(post.text) || 'Job post'
  }
  if (post.kind === 'PAGE') {
    return post.title ? `${firstLine(post.title, 50)} · ${post.url ?? ''}` : (post.url ?? 'Page')
  }
  return `"${firstLine(post.text)}"`
}

function kindLabelOf(post: StoredPost): string {
  if (post.kind === 'JOB') return 'Job'
  if (post.kind === 'PAGE') return 'Page'
  return post.author ? `Post by ${post.author}` : 'Post'
}

/** True when the row's one line does not already show all of the text. */
function hasMore(post: StoredPost): boolean {
  const text = post.text.replace(/\s+/g, ' ').trim()
  return post.kind === 'POST' ? text.length > SUMMARY_LENGTH : text !== ''
}

interface PostRowProps {
  post: StoredPost
  selected: boolean
  disabled: boolean
  onToggle: () => void
  onRemove: () => void
}

/** One collected post: tick it, read all of its text, or remove it from the list. */
export function PostRow({ post, selected, disabled, onToggle, onRemove }: PostRowProps) {
  const [open, setOpen] = useState(false)
  const textId = useId()
  const summary = summaryOf(post)

  return (
    <li className="post">
      <div className="post-line">
        <label className="post-row">
          <input type="checkbox" checked={selected} disabled={disabled} onChange={onToggle} />
          <span className="post-summary">{summary}</span>
          <span className="post-kind">{kindLabelOf(post)}</span>
        </label>
        <button
          type="button"
          className="remove"
          aria-label={`Remove ${summary}`}
          title="Remove from the list"
          disabled={disabled}
          onClick={onRemove}
        >
          ×
        </button>
      </div>
      {hasMore(post) ? (
        <button
          type="button"
          className="more"
          aria-label={`${open ? 'Read less' : 'Read more'}: ${summary}`}
          aria-expanded={open}
          aria-controls={textId}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Read less' : 'Read more'}
        </button>
      ) : null}
      <div id={textId} hidden={!open} className="post-text">
        {open ? (
          <>
            <p>{post.text}</p>
            {post.cutOff ? <p className="muted">The text may be incomplete.</p> : null}
          </>
        ) : null}
      </div>
      {post.problem ? <p className="problem">{post.problem}</p> : null}
    </li>
  )
}

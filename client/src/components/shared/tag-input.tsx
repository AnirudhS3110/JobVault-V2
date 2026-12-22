import { X } from 'lucide-react'
import { useId, useState, type ChangeEvent, type ClipboardEvent, type KeyboardEvent } from 'react'
import { cn } from '@/lib/utils'

export interface TagInputMessages {
  duplicate: string
  tooLong: string
  tooMany: string
}

interface TagInputProps {
  /** Goes on the text box, so a `<label htmlFor>` names it. */
  id: string
  values: readonly string[]
  onChange: (values: string[]) => void
  maxItems: number
  maxLength: number
  messages: TagInputMessages
  /** Names the list of tags for screen readers ("Skills"). */
  listLabel: string
  /** How two tags are compared to refuse a repeat; the whole text ignoring letter case by default. */
  duplicateKey?: (value: string) => string
  disabled?: boolean
  invalid?: boolean
  describedBy?: string
  className?: string
}

/** Splits typed or pasted text at commas and line breaks into trimmed, non-empty pieces. */
function pieces(text: string): string[] {
  return text
    .split(/[,\n\r]/)
    .map((piece) => piece.trim())
    .filter((piece) => piece !== '')
}

/**
 * A list of short plain-text tags (the skills of a job). Enter or a comma adds what is typed, pasted text is split at
 * commas and line breaks, and Backspace in an empty box removes the last tag. A tag that is too long, repeated (any
 * letter case) or over the limit is refused with a reason and what was typed stays in the box. Typed text is also
 * added when the box loses focus, so nothing the person typed is lost by clicking Save. Each tag has its own
 * remove button; the box never submits the form around it.
 */
export function TagInput({
  id,
  values,
  onChange,
  maxItems,
  maxLength,
  messages,
  listLabel,
  duplicateKey = (value) => value.toLowerCase(),
  disabled = false,
  invalid = false,
  describedBy,
  className,
}: TagInputProps) {
  const noticeId = useId()
  const [text, setText] = useState('')
  const [notice, setNotice] = useState('')

  /** Adds the pieces that are acceptable, in order; returns the pieces that were not, and says why. */
  const add = (candidates: string[]): string[] => {
    const next = [...values]
    const refused: string[] = []
    let reason = ''
    for (const candidate of candidates) {
      if (candidate.length > maxLength) {
        refused.push(candidate)
        reason = messages.tooLong
      } else if (next.some((tag) => duplicateKey(tag) === duplicateKey(candidate))) {
        refused.push(candidate)
        reason = messages.duplicate
      } else if (next.length >= maxItems) {
        refused.push(candidate)
        reason = messages.tooMany
      } else {
        next.push(candidate)
      }
    }
    if (next.length !== values.length) onChange(next)
    setNotice(reason)
    return refused
  }

  const commit = () => {
    const refused = add(pieces(text))
    setText(refused.join(', '))
  }

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value
    if (!value.includes(',')) {
      setText(value)
      if (notice) setNotice('')
      return
    }
    const refused = add(pieces(value))
    setText(refused.join(', '))
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      commit()
    } else if (event.key === 'Backspace' && text === '' && values.length > 0) {
      onChange(values.slice(0, -1))
      setNotice('')
    }
  }

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text')
    if (!/[,\n\r]/.test(pasted)) return
    event.preventDefault()
    const refused = add(pieces(`${text},${pasted}`))
    setText(refused.join(', '))
  }

  const remove = (index: number) => {
    onChange(values.filter((_, position) => position !== index))
    setNotice('')
    document.getElementById(id)?.focus()
  }

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {values.length > 0 && (
        <ul aria-label={listLabel} className="flex flex-wrap gap-1.5">
          {values.map((tag, index) => (
            <li
              key={tag}
              className="inline-flex max-w-full items-center gap-1 rounded-sm bg-muted py-0.5 pr-0.5 pl-2 text-sm text-foreground"
            >
              <span className="min-w-0 break-words">{tag}</span>
              <button
                type="button"
                disabled={disabled}
                aria-label={`Remove ${tag}`}
                onClick={() => remove(index)}
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-background hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        id={id}
        type="text"
        value={text}
        disabled={disabled}
        autoComplete="off"
        aria-invalid={invalid || notice !== '' ? true : undefined}
        aria-describedby={[describedBy, noticeId].filter(Boolean).join(' ')}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onBlur={commit}
        className="h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30"
      />
      <p id={noticeId} role="status" className={notice ? 'text-xs text-destructive' : 'sr-only'}>
        {notice}
      </p>
    </div>
  )
}

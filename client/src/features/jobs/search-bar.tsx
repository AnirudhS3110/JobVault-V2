import { Search, X } from 'lucide-react'
import { useEffect, useId, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { normalizeQuery } from '@/features/jobs/use-explore-params'
import {
  CLEAR_SEARCH_BOX,
  SEARCH_LABEL,
  SEARCH_LIMIT_HINT,
  SEARCH_MAX_LENGTH,
  SEARCH_PLACEHOLDER,
  SEARCH_TERM_LIMIT,
} from '@/features/jobs/jobs-copy'

/** Time after the last keystroke before the search runs. Enter runs it at once. */
export const SEARCH_DEBOUNCE_MS = 400

interface SearchBarProps {
  /** The search text in the URL. */
  query: string
  onSearch: (query: string) => void
  /** The label for the box and its placeholder; the jobs list's words by default. */
  label?: string
  placeholder?: string
}

/**
 * The text box keeps what is typed; the URL gets the trimmed text once typing pauses. When the URL changes by
 * itself (back button, a shared link) the box follows it.
 */
export function SearchBar({ query, onSearch, label = SEARCH_LABEL, placeholder = SEARCH_PLACEHOLDER }: SearchBarProps) {
  const inputId = useId()
  const hintId = useId()
  const [text, setText] = useState(query)
  const [seenQuery, setSeenQuery] = useState(query)

  // Follow the URL without an effect: adjusting state while rendering is React's pattern for "state derived from a prop".
  if (query !== seenQuery) {
    setSeenQuery(query)
    if (query !== normalizeQuery(text)) setText(query)
  }

  const typed = normalizeQuery(text)
  useEffect(() => {
    if (typed === query) return
    const timer = window.setTimeout(() => onSearch(typed), SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [typed, query, onSearch])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSearch(typed)
  }
  const clear = () => {
    setText('')
    onSearch('')
  }
  const overTermLimit = typed.split(/\s+/).filter(Boolean).length > SEARCH_TERM_LIMIT

  return (
    <form role="search" onSubmit={submit} className="flex flex-col gap-1.5 pb-6">
      <label htmlFor={inputId} className="sr-only">
        {label}
      </label>
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          id={inputId}
          type="search"
          value={text}
          maxLength={SEARCH_MAX_LENGTH}
          placeholder={placeholder}
          autoComplete="off"
          aria-describedby={overTermLimit ? hintId : undefined}
          onChange={(event) => setText(event.target.value)}
          className="h-10 w-full rounded-lg border border-border bg-background pr-10 pl-9 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm [&::-webkit-search-cancel-button]:appearance-none"
        />
        {text && (
          <Button type="button" variant="ghost" size="icon-sm" aria-label={CLEAR_SEARCH_BOX} onClick={clear} className="absolute top-1/2 right-1.5 -translate-y-1/2">
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
      {overTermLimit && (
        <p id={hintId} className="text-sm text-muted-foreground">
          {SEARCH_LIMIT_HINT}
        </p>
      )}
    </form>
  )
}

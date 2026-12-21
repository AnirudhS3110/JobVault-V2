import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { extractionKeys, fetchExtraction, isExtractionId } from '@/features/extraction/add-job-api'
import { isFinished } from '@/features/extraction/extraction-schemas'
import { pollDelay } from '@/features/extraction/poll-delay'
import { useExtractionStream } from '@/features/extraction/use-extraction-stream'

/** While changes are pushed, a check this often covers a lost message or a worker that stopped. */
const LIVE_POLL_MS = 30_000

/**
 * One task until it finishes. The server pushes every change (`useExtractionStream`, docs/DECISIONS.md section Z); while
 * it cannot, the task is checked every couple of seconds with a gently growing pause (`pollDelay`). Checks stop at
 * COMPLETED or FAILED, pause while the tab is hidden and end when the page is left. Nothing is requested for an id that
 * could not be one (the server would answer 400).
 * `staleTime` is 0 so coming back to a page always looks again instead of showing a copy up to 30 s old.
 */
export function useExtractionTask(id: string) {
  const isValidId = isExtractionId(id)
  const [isLive, setIsLive] = useState(false)

  const query = useQuery({
    queryKey: extractionKeys.detail(id),
    queryFn: ({ signal }) => fetchExtraction(id, signal),
    enabled: isValidId,
    staleTime: 0,
    refetchInterval: ({ state }) => {
      if (!state.data || isFinished(state.data)) return false
      return isLive ? LIVE_POLL_MS : pollDelay(state.dataUpdateCount)
    },
  })
  useExtractionStream(id, isValidId && query.data !== undefined && !isFinished(query.data), setIsLive)

  return query
}

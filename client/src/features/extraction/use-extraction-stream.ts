import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { extractionKeys } from '@/features/extraction/add-job-api'
import { extractionTaskResponseSchema, isFinished, type ExtractionTask } from '@/features/extraction/extraction-schemas'
import { env } from '@/lib/env'

/** The task in a pushed message, or `null` when the message is not what docs/API.md describes. */
function readMessage(event: Event): ExtractionTask | null {
  if (!(event instanceof MessageEvent)) return null
  try {
    const parsed = extractionTaskResponseSchema.safeParse(JSON.parse(String(event.data)))
    return parsed.success ? parsed.data.task : null
  } catch {
    return null
  }
}

/**
 * Listens to `GET /api/extractions/:id/events` while `enabled` and puts every pushed task in the query cache, where
 * `useExtractionTask` finds it. `onLiveChange` (keep it stable) hears whether the stream is connected: when it is not
 * (refused, dropped, or a browser without `EventSource`), polling carries on. The browser reconnects a dropped stream by itself.
 */
export function useExtractionStream(id: string, enabled: boolean, onLiveChange: (isLive: boolean) => void): void {
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') return

    const queryKey = extractionKeys.detail(id)
    const source = new EventSource(`${env.apiBaseUrl}/extractions/${id}/events`, { withCredentials: true })
    let latest = 0

    const store = async (task: ExtractionTask) => {
      latest += 1
      const mine = latest
      // An answer still on its way is older than this message. Cancelling restores the previous data, so wait for it.
      await queryClient.cancelQueries({ queryKey, exact: true })
      if (mine === latest) queryClient.setQueryData(queryKey, task)
    }

    source.addEventListener('open', () => onLiveChange(true))
    source.addEventListener('error', () => onLiveChange(false))
    source.addEventListener('task', (event) => {
      const task = readMessage(event)
      if (!task) {
        source.close()
        onLiveChange(false)
        return
      }
      // The server ends the stream here; closing first keeps the browser from connecting again.
      if (isFinished(task)) source.close()
      void store(task)
    })

    return () => {
      source.close()
      onLiveChange(false)
    }
  }, [enabled, id, onLiveChange, queryClient])
}

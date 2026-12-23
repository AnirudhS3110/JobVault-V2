import { http, HttpResponse } from 'msw'
import type { ExtractionTask } from '@/features/extraction/extraction-schemas'
import { errorEnvelope } from '@/test/extraction-handlers'

export const PENDING_LIST_LABEL = 'Pending posts'
export const PENDING_PAGE_SIZE = 20

/**
 * A small in-memory version of the pending-posts endpoints: `GET /api/extractions/pending`,
 * `POST /api/extractions/:id/retry` and `POST /api/extractions/:id/dismiss`.
 */
export function fakePendingServer(initial: readonly ExtractionTask[] = []) {
  const tasks = new Map(initial.map((task) => [task.id, { ...task }]))
  const listRequests: URL[] = []
  const retryRequests: string[] = []
  const dismissRequests: string[] = []
  let gateRetry: (() => Promise<void>) | undefined
  let gateDismiss: (() => Promise<void>) | undefined
  const refuse = new Set<string>()

  const handlers = [
    http.get('*/api/extractions/pending', ({ request }) => {
      const url = new URL(request.url)
      listRequests.push(url)
      const page = Number(url.searchParams.get('page') ?? '1')
      const limit = Number(url.searchParams.get('limit') ?? String(PENDING_PAGE_SIZE))
      const all = [...tasks.values()]
      const start = (page - 1) * limit
      return HttpResponse.json({
        success: true,
        data: {
          tasks: all.slice(start, start + limit),
          pagination: { page, limit, total: all.length, totalPages: Math.ceil(all.length / limit) },
        },
      })
    }),
    http.post('*/api/extractions/:id/retry', async ({ params }) => {
      const id = String(params.id)
      retryRequests.push(id)
      if (gateRetry) await gateRetry()
      const task = tasks.get(id)
      if (!task) return errorEnvelope(404, 'NOT_FOUND', 'Extraction not found')
      if (task.origin !== 'EXTENSION' || task.status !== 'FAILED') {
        return errorEnvelope(409, 'EXTRACTION_NOT_RETRYABLE', 'Only a failed post can be tried again.')
      }
      const updated: ExtractionTask = {
        ...task,
        status: 'QUEUED',
        stage: 'QUEUED',
        error: null,
        captured: task.captured ? { ...task.captured, text: '' } : null,
      }
      tasks.set(id, updated)
      return HttpResponse.json({ success: true, data: { task: updated } }, { status: 200 })
    }),
    http.post('*/api/extractions/:id/dismiss', async ({ params }) => {
      const id = String(params.id)
      dismissRequests.push(id)
      if (gateDismiss) await gateDismiss()
      if (refuse.has(id)) return errorEnvelope(500, 'INTERNAL_SERVER_ERROR', 'Something went wrong')
      const task = tasks.get(id)
      if (!task) return errorEnvelope(404, 'NOT_FOUND', 'Extraction not found')
      if (task.origin === 'EXTENSION') {
        tasks.delete(id)
      }
      return new HttpResponse(null, { status: 204 })
    }),
  ]

  return {
    handlers,
    listRequests,
    retryRequests,
    dismissRequests,
    /** Replace a task in the fake server, or remove it when `null`. */
    setTask(id: string, task: ExtractionTask | null) {
      if (task === null) tasks.delete(id)
      else tasks.set(id, task)
    },
    gateRetry(promise: () => Promise<void>) {
      gateRetry = promise
    },
    gateDismiss(promise: () => Promise<void>) {
      gateDismiss = promise
    },
    refuseDismiss(id: string) {
      refuse.add(id)
    },
  }
}

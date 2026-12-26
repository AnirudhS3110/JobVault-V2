import { http, HttpResponse } from 'msw'
import type { ExtractionTask } from '@/features/extraction/extraction-schemas'
import { JOB_SITES, type JobSite } from '@/lib/job-sites'
import { errorEnvelope } from '@/test/extraction-handlers'

export const PENDING_LIST_LABEL = 'Pending posts'
export const PENDING_PAGE_SIZE = 20

const SITE_DOMAINS: Record<Exclude<JobSite, 'OTHER'>, readonly string[]> = {
  LINKEDIN: ['linkedin.com', 'lnkd.in'],
  NAUKRI: ['naukri.com'],
  INDEED: ['indeed.com', 'indeed.co.in'],
  INTERNSHALA: ['internshala.com'],
  UNSTOP: ['unstop.com'],
  FOUNDIT: ['foundit.in', 'foundit.com', 'monsterindia.com'],
  GLASSDOOR: ['glassdoor.com', 'glassdoor.co.in'],
  WELLFOUND: ['wellfound.com', 'angel.co'],
  INSTAHYRE: ['instahyre.com'],
  CUTSHORT: ['cutshort.io'],
  HIRIST: ['hirist.com', 'hirist.tech'],
}

function siteOfSource(sourceUrl: string | null): JobSite {
  if (!sourceUrl) return 'OTHER'
  let host: string
  try {
    host = new URL(sourceUrl).hostname.toLowerCase()
  } catch {
    return 'OTHER'
  }
  for (const site of JOB_SITES) {
    if (site === 'OTHER') continue
    if (SITE_DOMAINS[site].some((domain) => host === domain || host.endsWith(`.${domain}`))) return site
  }
  return 'OTHER'
}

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
      const chosenSites = new Set(url.searchParams.getAll('site'))
      const filtered =
        chosenSites.size === 0 ? all : all.filter((task) => chosenSites.has(siteOfSource(task.sourceUrl)))
      const counts = new Map<JobSite, number>()
      for (const task of all) {
        const site = siteOfSource(task.sourceUrl)
        counts.set(site, (counts.get(site) ?? 0) + 1)
      }
      const sites = JOB_SITES.map((value) => ({ value, count: counts.get(value) ?? 0 })).filter(
        (option) => option.count > 0 || chosenSites.has(option.value),
      )
      const start = (page - 1) * limit
      return HttpResponse.json({
        success: true,
        data: {
          tasks: filtered.slice(start, start + limit),
          pagination: {
            page,
            limit,
            total: filtered.length,
            totalPages: Math.ceil(filtered.length / limit),
          },
          sites,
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

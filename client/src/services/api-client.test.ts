import { delay, http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/services/api-client'
import { ApiError } from '@/services/api-error'
import { server } from '@/test/msw-server'

// Response bodies below are copied from docs/API.md.
const health = { status: 'ok', uptime: 12.34, timestamp: '2026-12-15T10:00:00.000Z' }

async function failureOf(call: Promise<unknown>): Promise<ApiError> {
  try {
    await call
  } catch (error) {
    if (error instanceof ApiError) return error
    throw error
  }
  throw new Error('Expected the call to fail')
}

describe('api client: success', () => {
  it('unwraps the { success, data } envelope', async () => {
    server.use(http.get('*/api/health', () => HttpResponse.json({ success: true, data: health })))

    await expect(apiGet<typeof health>('/health')).resolves.toEqual(health)
  })

  it('treats a 204 No Content as success with no body', async () => {
    server.use(http.post('*/api/extractions/:id/dismiss', () => new HttpResponse(null, { status: 204 })))

    await expect(apiPost('/extractions/x/dismiss')).resolves.toBeUndefined()
  })

  it('sends a JSON body and unwraps the answer for POST, PATCH and DELETE', async () => {
    let received: unknown
    server.use(
      http.post('*/api/applications', async ({ request }) => {
        received = await request.json()
        return HttpResponse.json({ success: true, data: { id: 'a1' } }, { status: 201 })
      }),
      http.patch('*/api/applications/a1', () => HttpResponse.json({ success: true, data: { id: 'a1', status: 'APPLIED' } })),
      http.delete('*/api/applications/a1', () => HttpResponse.json({ success: true, data: { deleted: true } })),
    )

    await expect(apiPost('/applications', { jobId: 'j1' })).resolves.toEqual({ id: 'a1' })
    expect(received).toEqual({ jobId: 'j1' })
    await expect(apiPatch('/applications/a1', { status: 'APPLIED' })).resolves.toEqual({ id: 'a1', status: 'APPLIED' })
    await expect(apiDelete('/applications/a1')).resolves.toEqual({ deleted: true })
  })

  it('sends query parameters', async () => {
    let search = ''
    server.use(
      http.get('*/api/jobs', ({ request }) => {
        search = new URL(request.url).search
        return HttpResponse.json({ success: true, data: { items: [] } })
      }),
    )

    await apiGet('/jobs', { params: { q: 'react', page: 2 } })
    expect(search).toBe('?q=react&page=2')
  })

  it('sends the session cookie credentials', async () => {
    let credentials = ''
    server.use(
      http.get('*/api/auth/me', ({ request }) => {
        credentials = request.credentials
        return HttpResponse.json({ success: true, data: { user: null } })
      }),
    )

    await apiGet('/auth/me')
    expect(credentials).toBe('include')
  })
})

describe('api client: failures become ApiError', () => {
  it('keeps code, message and details of a VALIDATION_ERROR', async () => {
    const body = {
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: [{ path: 'email', message: 'Invalid email' }],
      },
    }
    server.use(http.post('*/api/jobs', () => HttpResponse.json(body, { status: 400 })))

    const error = await failureOf(apiPost('/jobs', {}))
    expect(error.status).toBe(400)
    expect(error.code).toBe('VALIDATION_ERROR')
    expect(error.message).toBe('Request validation failed')
    expect(error.details).toEqual([{ path: 'email', message: 'Invalid email' }])
  })

  it.each([
    [401, 'UNAUTHORIZED', 'Authentication required'],
    [403, 'FORBIDDEN', 'Not allowed'],
    [404, 'NOT_FOUND', 'Not found'],
    [500, 'INTERNAL_SERVER_ERROR', 'Something went wrong'],
  ])('maps a %i %s answer', async (status, code, message) => {
    server.use(http.get('*/api/jobs/x', () => HttpResponse.json({ success: false, error: { code, message } }, { status })))

    const error = await failureOf(apiGet('/jobs/x'))
    expect(error).toMatchObject({ status, code, message })
    expect(error.details).toBeUndefined()
    expect(error.isClientError).toBe(status < 500)
  })

  it('keeps structured details of a restricted-site answer', async () => {
    const body = {
      success: false,
      error: { code: 'SITE_RESTRICTED', message: 'Automatic extraction is unavailable for this site', details: { manualEntry: true } },
    }
    server.use(http.post('*/api/extractions', () => HttpResponse.json(body, { status: 422 })))

    const error = await failureOf(apiPost('/extractions', { url: 'https://example.com/job' }))
    expect(error.code).toBe('SITE_RESTRICTED')
    expect(error.details).toEqual({ manualEntry: true })
  })

  it('reports an HTML answer (for example from a proxy) as INVALID_RESPONSE, keeping the status', async () => {
    server.use(http.get('*/api/health', () => new HttpResponse('<html>Bad gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } })))

    const error = await failureOf(apiGet('/health'))
    expect(error).toMatchObject({ status: 502, code: 'INVALID_RESPONSE' })
    expect(error.message).not.toContain('<html>')
  })

  it('reports a 2xx answer that is not an envelope as INVALID_RESPONSE', async () => {
    server.use(http.get('*/api/health', () => HttpResponse.json({ status: 'ok' })))

    expect(await failureOf(apiGet('/health'))).toMatchObject({ status: 200, code: 'INVALID_RESPONSE' })
  })

  it('reports an error envelope without a code as INVALID_RESPONSE', async () => {
    server.use(http.get('*/api/health', () => HttpResponse.json({ success: false, error: {} }, { status: 500 })))

    expect(await failureOf(apiGet('/health'))).toMatchObject({ status: 500, code: 'INVALID_RESPONSE' })
  })

  it('reports an unreachable server as NETWORK_ERROR with status 0', async () => {
    server.use(http.get('*/api/health', () => HttpResponse.error()))

    expect(await failureOf(apiGet('/health'))).toMatchObject({ status: 0, code: 'NETWORK_ERROR' })
  })

  it('reports a slow server as TIMEOUT with status 0', async () => {
    server.use(
      http.get('*/api/health', async () => {
        await delay(500)
        return HttpResponse.json({ success: true, data: health })
      }),
    )

    expect(await failureOf(apiGet('/health', { timeout: 20 }))).toMatchObject({ status: 0, code: 'TIMEOUT' })
  })

  it('does not turn a cancelled request into an ApiError', async () => {
    server.use(
      http.get('*/api/health', async () => {
        await delay(500)
        return HttpResponse.json({ success: true, data: health })
      }),
    )
    const controller = new AbortController()
    const call = apiGet('/health', { signal: controller.signal })
    controller.abort()

    const error: unknown = await call.then(
      () => undefined,
      (caught: unknown) => caught,
    )
    expect(error).toBeDefined()
    expect(error).not.toBeInstanceOf(ApiError)
  })
})

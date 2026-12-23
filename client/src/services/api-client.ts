import axios, { type AxiosRequestConfig, type AxiosResponse } from 'axios'
import { env } from '@/lib/env'
import { errorEnvelopeSchema, successEnvelopeSchema } from '@/services/api-envelope'
import { ApiError } from '@/services/api-error'

const REQUEST_TIMEOUT_MS = 30_000

/** The single Axios instance. The session cookie is sent on every call (docs/API.md "Authentication"). */
export const apiClient = axios.create({
  baseURL: env.apiBaseUrl,
  withCredentials: true,
  timeout: REQUEST_TIMEOUT_MS,
  headers: { Accept: 'application/json' },
})

const UNEXPECTED_RESPONSE_MESSAGE = 'The server sent an unexpected response. Please try again.'

export function unwrap<T>(response: AxiosResponse<unknown>): T {
  // Endpoints such as dismiss answer 204 with no body.
  if (response.status === 204) {
    return undefined as T
  }
  const envelope = successEnvelopeSchema.safeParse(response.data)
  if (!envelope.success) {
    throw new ApiError({ status: response.status, code: 'INVALID_RESPONSE', message: UNEXPECTED_RESPONSE_MESSAGE })
  }
  // The shape of `data` is the contract in docs/API.md; each feature types its own calls.
  return envelope.data.data as T
}

function toApiError(error: unknown): unknown {
  // A cancelled request (TanStack Query abort) is not a failure to report.
  if (!axios.isAxiosError(error) || axios.isCancel(error)) return error

  if (error.response) {
    const envelope = errorEnvelopeSchema.safeParse(error.response.data)
    if (envelope.success) {
      const { code, message, details } = envelope.data.error
      return new ApiError({ status: error.response.status, code, message, details })
    }
    return new ApiError({ status: error.response.status, code: 'INVALID_RESPONSE', message: UNEXPECTED_RESPONSE_MESSAGE })
  }

  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
    return new ApiError({ status: 0, code: 'TIMEOUT', message: 'The server took too long to answer. Please try again.' })
  }
  return new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'Could not reach the server. Check your connection and try again.' })
}

async function request<T>(config: AxiosRequestConfig): Promise<T> {
  try {
    return unwrap<T>(await apiClient.request<unknown>(config))
  } catch (error) {
    throw toApiError(error)
  }
}

export function apiGet<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  return request<T>({ ...config, method: 'GET', url })
}

export function apiPost<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
  return request<T>({ ...config, method: 'POST', url, data })
}

export function apiPatch<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
  return request<T>({ ...config, method: 'PATCH', url, data })
}

export function apiDelete<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  return request<T>({ ...config, method: 'DELETE', url })
}

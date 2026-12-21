import { act } from '@testing-library/react'
import { vi } from 'vitest'
import type { ExtractionTask } from '@/features/extraction/extraction-schemas'

/** Stands in for the browser's `EventSource`, which jsdom does not have. A test plays the server's part. */
export class FakeEventSource extends EventTarget {
  static opened: FakeEventSource[] = []
  readonly url: string
  readonly withCredentials: boolean
  closed = false

  constructor(url: string, init?: EventSourceInit) {
    super()
    this.url = url
    this.withCredentials = init?.withCredentials ?? false
    FakeEventSource.opened.push(this)
  }

  close(): void {
    this.closed = true
  }

  connect(): void {
    act(() => void this.dispatchEvent(new Event('open')))
  }

  fail(): void {
    act(() => void this.dispatchEvent(new Event('error')))
  }

  sendRaw(data: string): void {
    act(() => void this.dispatchEvent(new MessageEvent('task', { data })))
  }

  send(task: ExtractionTask): void {
    this.sendRaw(JSON.stringify({ task }))
  }
}

/** Gives the page an `EventSource`. Undo with `vi.unstubAllGlobals()`. */
export function installFakeEventSource(): typeof FakeEventSource {
  FakeEventSource.opened = []
  vi.stubGlobal('EventSource', FakeEventSource)
  return FakeEventSource
}

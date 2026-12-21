import type { Response } from 'express';
import { AppError } from '../../utils/app-error.js';
import type { ExtractionEvents } from './extraction.events.js';
import { EXTRACTION_ERROR_MESSAGES } from './extraction.messages.js';
import type { ExtractionTaskView } from './extraction.service.js';

/*
 * Server-Sent Events for one extraction task (docs/DECISIONS.md section Z). MongoDB is the source
 * of truth: a message from Redis only says "read the task again". When a stream is refused or
 * ends early, the client polls, so nothing here has to be delivered at any cost.
 */

export interface ExtractionStreamsOptions {
  events: ExtractionEvents;
  /** Open streams per user in this process. Browsers allow about six connections per host anyway. */
  maxPerUser?: number;
  /** Keeps proxies from dropping a quiet connection. */
  heartbeatMs?: number;
  /** The browser reconnects after this, which checks its session again. */
  maxDurationMs?: number;
}

export interface OpenStreamInput {
  userId: string;
  taskId: string;
  /** Reads the task as its owner. Called again after every change. */
  read: () => Promise<ExtractionTaskView>;
  res: Response;
}

export interface ExtractionStreams {
  /** Starts streaming on `res`. Throws, before anything is sent, when no stream can be opened. */
  open(input: OpenStreamInput): void;
  /** Ends every stream and refuses new ones. An open stream would keep the HTTP server from closing. */
  close(): void;
}

export function createExtractionStreams(options: ExtractionStreamsOptions): ExtractionStreams {
  const { events, maxPerUser = 5, heartbeatMs = 20_000, maxDurationMs = 5 * 60 * 1000 } = options;
  const openByUser = new Map<string, number>();
  const stops = new Set<() => void>();
  let closing = false;

  function open({ userId, taskId, read, res }: OpenStreamInput): void {
    if (closing) {
      throw new AppError(503, 'EXTRACTION_UNAVAILABLE', EXTRACTION_ERROR_MESSAGES.QUEUE_UNAVAILABLE);
    }
    const alreadyOpen = openByUser.get(userId) ?? 0;
    if (alreadyOpen >= maxPerUser) {
      throw new AppError(429, 'TOO_MANY_STREAMS', 'Too many open extraction streams');
    }
    if (res.closed) {
      return; // The browser left while its session was being checked.
    }
    openByUser.set(userId, alreadyOpen + 1);

    let stopped = false;
    let reading = false;
    let changedWhileReading = false;

    /** One read at a time, so an older state can never be sent after a newer one. */
    async function send(): Promise<void> {
      if (reading) {
        changedWhileReading = true;
        return;
      }
      reading = true;
      try {
        do {
          changedWhileReading = false;
          const task = await read();
          if (stopped) {
            return;
          }
          res.write(`event: task\ndata: ${JSON.stringify({ task })}\n\n`);
          if (task.status === 'COMPLETED' || task.status === 'FAILED') {
            stop();
            return;
          }
        } while (changedWhileReading);
      } catch (error) {
        // An expired task (404) is expected here; the client's next request reports it properly.
        if (!(error instanceof AppError)) {
          console.error('Extraction stream ended: the task could not be read');
        }
        stop();
      } finally {
        reading = false;
      }
    }

    function stop(): void {
      if (stopped) {
        return;
      }
      stopped = true;
      unsubscribe();
      clearInterval(heartbeat);
      clearTimeout(deadline);
      stops.delete(stop);
      const remaining = (openByUser.get(userId) ?? 1) - 1;
      if (remaining > 0) {
        openByUser.set(userId, remaining);
      } else {
        openByUser.delete(userId);
      }
      res.end();
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();

    const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), heartbeatMs);
    const deadline = setTimeout(stop, maxDurationMs);
    // Subscribed before the first read, so no change can fall between the two.
    const unsubscribe = events.subscribe(taskId, () => void send());
    stops.add(stop);
    res.on('close', stop);
    void send();
  }

  return {
    open,
    close(): void {
      closing = true;
      [...stops].forEach((stop) => stop());
    },
  };
}

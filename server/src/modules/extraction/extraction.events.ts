import { createRedisClient } from './redis-connection.js';

/*
 * "This task changed" messages from the worker to the API, over Redis pub/sub. A message is the
 * task id and nothing else; the API reads the task itself from MongoDB. Delivery is best effort:
 * a message sent while a side is disconnected is lost, and the client's slow poll covers it.
 */

export const EXTRACTION_EVENTS_CHANNEL = 'extraction:changed';

/** How long the worker waits for Redis before giving up on one announcement. */
const PUBLISH_TIMEOUT_MS = 2000;
const TASK_ID_PATTERN = /^[0-9a-f]{24}$/;

export interface ExtractionPublisher {
  publish(taskId: string): Promise<void>;
  close(): void;
}

export interface ExtractionEvents {
  /** Calls `listener` whenever the task changes, until the returned function is called. */
  subscribe(taskId: string, listener: () => void): () => void;
}

export interface ExtractionSubscriber extends ExtractionEvents {
  close(): void;
}

/** The worker's end. Fails at once when Redis is down, so an outage cannot stall an extraction. */
export function createExtractionPublisher(
  redisUrl: string,
  channel: string = EXTRACTION_EVENTS_CHANNEL,
): ExtractionPublisher {
  const connection = createRedisClient(redisUrl, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    commandTimeout: PUBLISH_TIMEOUT_MS,
  });
  return {
    async publish(taskId: string): Promise<void> {
      await connection.publish(channel, taskId);
    },
    close: () => connection.disconnect(),
  };
}

/** The API's end: one Redis connection per process, however many streams are open. */
export function createExtractionSubscriber(
  redisUrl: string,
  channel: string = EXTRACTION_EVENTS_CHANNEL,
): ExtractionSubscriber {
  const listeners = new Map<string, Set<() => void>>();
  // ioredis subscribes again by itself after a reconnect.
  const connection = createRedisClient(redisUrl, { maxRetriesPerRequest: null, connectionName: channel });
  connection.on('message', (_channel: string, taskId: string) => {
    if (TASK_ID_PATTERN.test(taskId)) {
      listeners.get(taskId)?.forEach((listener) => listener());
    }
  });
  connection.subscribe(channel).catch(() => {
    console.error('Could not subscribe to extraction changes; clients fall back to polling');
  });

  return {
    subscribe(taskId, listener) {
      const key = taskId.toLowerCase();
      const existing = listeners.get(key) ?? new Set<() => void>();
      existing.add(listener);
      listeners.set(key, existing);
      return () => {
        existing.delete(listener);
        if (existing.size === 0 && listeners.get(key) === existing) {
          listeners.delete(key);
        }
      };
    },
    close: () => connection.disconnect(),
  };
}

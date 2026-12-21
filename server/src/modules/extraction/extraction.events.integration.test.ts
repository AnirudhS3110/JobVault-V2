import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { isReachable } from '../../test/service-available.js';
import { createExtractionPublisher, createExtractionSubscriber } from './extraction.events.js';
import { createRedisClient, parseRedisUrl } from './redis-connection.js';

// Real Redis (docker compose up -d redis). Skipped, with the reason shown, when unreachable.
const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
const redis = parseRedisUrl(redisUrl);
const available = await isReachable(redis.host, redis.port);

describe.skipIf(!available)('extraction events against real Redis', () => {
  // A channel of its own, so a running API or worker is not disturbed.
  const channel = `test:extraction:${randomUUID()}`;
  const publisher = createExtractionPublisher(redisUrl, channel);
  const subscriber = createExtractionSubscriber(redisUrl, channel);
  const admin = createRedisClient(redisUrl);

  const subscriberCount = async (): Promise<number> => Number((await admin.pubsub('NUMSUB', channel))[1]);
  const ready = () => vi.waitFor(async () => expect(await subscriberCount()).toBe(1), 10_000);

  afterAll(() => {
    publisher.close();
    subscriber.close();
    admin.disconnect();
  });

  it('delivers a change to the listeners of that task only, until they unsubscribe', async () => {
    await ready();
    const taskId = new Types.ObjectId().toString();
    const listener = vi.fn();
    const other = vi.fn();
    const unsubscribe = subscriber.subscribe(taskId, listener);
    subscriber.subscribe(new Types.ObjectId().toString(), other);

    await publisher.publish(taskId);
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
    expect(other).not.toHaveBeenCalled();

    unsubscribe();
    const last = vi.fn();
    subscriber.subscribe(taskId, last);
    await publisher.publish(taskId);
    await vi.waitFor(() => expect(last).toHaveBeenCalledTimes(1));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('listens again after its connection is dropped', async () => {
    await ready();
    const taskId = new Types.ObjectId().toString();
    const listener = vi.fn();
    subscriber.subscribe(taskId, listener);

    // Kill only this test's subscriber, found by its connection name.
    const findId = async (): Promise<string | undefined> => {
      const clients = String(await admin.client('LIST')).split('\n');
      return clients.find((line) => line.includes(` name=${channel} `))?.match(/^id=(\d+)/)?.[1];
    };
    const id = await findId();
    if (!id) {
      throw new Error('subscriber connection not found');
    }
    await admin.client('KILL', 'ID', id);
    await vi.waitFor(async () => {
      const next = await findId();
      expect(next).toBeDefined();
      expect(next).not.toBe(id);
    }, 10_000);
    await ready();

    await publisher.publish(taskId);
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1), 5000);
  });
});

describe.skipIf(available)('extraction events against real Redis (skipped)', () => {
  it.skip(`Redis is not reachable at ${redis.host}:${redis.port}; run "docker compose up -d redis"`, () => undefined);
});

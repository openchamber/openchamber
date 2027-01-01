import { z } from 'zod';
import { isRecord } from '../shared/object-guards.js';

const CLIENT_KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
const SETTLED_ENQUEUE_LIMIT = 500;

export const isClientKey = (value: string) => CLIENT_KEY_PATTERN.test(value);

export const parseClientKey = (value: string) => {
  if (!isClientKey(value)) throw new TypeError('clientKey is invalid');
  return value;
};

export type SettledOutcome = 'delivered' | 'removed';
export type SettledKeys = ReadonlyMap<string, SettledOutcome>;

export const settledHandle = (sessionId: string, clientKey: string) => `${sessionId}:${clientKey}`;

export const withSettled = (keys: SettledKeys, sessionId: string, clientKeys: (string | undefined)[], outcome: SettledOutcome): SettledKeys => {
  const next = new Map(keys);
  for (const clientKey of clientKeys) {
    if (clientKey) next.set(settledHandle(sessionId, clientKey), outcome);
  }
  for (const oldest of next.keys()) {
    if (next.size <= SETTLED_ENQUEUE_LIMIT) break;
    next.delete(oldest);
  }
  return next;
};

export const parseSettledKeys = z.unknown().transform((stored): SettledKeys => new Map(
  Object.entries(isRecord(stored) ? stored : {}).filter((entry): entry is [string, SettledOutcome] => entry[1] === 'delivered' || entry[1] === 'removed'),
)).parse;

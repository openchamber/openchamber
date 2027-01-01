import { z } from 'zod';
import { isRecord, isString } from '../shared/object-guards.js';

const CLIENT_KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
const SETTLED_ENQUEUE_LIMIT = 500;

type KeyedItem = { id: string; clientKey?: string };

export const isClientKey = (value: string) => CLIENT_KEY_PATTERN.test(value);

export const parseClientKey = (value: string) => {
  if (!isClientKey(value)) throw new TypeError('clientKey is invalid');
  return value;
};

const conflict = (message: string) => Object.assign(new Error(message), { status: 409 });

type Receipt = { session: string; key: string; id: string };
export const handleOf = (sessionId: string, clientKey: string) => `${sessionId}\0${clientKey}`;

const receiptRowsSchema = z.unknown().transform((value): Receipt[] | undefined => {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > SETTLED_ENQUEUE_LIMIT) throw new Error('Invalid queue receipts');
  const restored: Receipt[] = [];
  for (const row of value) {
    if (!isRecord(row) || !isString(row.session) || !/^[A-Za-z0-9_-]{4,128}$/.test(row.session)
      || !isString(row.key) || !isClientKey(row.key) || !isString(row.id) || !row.id) {
      throw new Error('Invalid queue receipt');
    }
    restored.push({ session: row.session, key: row.key, id: row.id });
  }
  return restored;
});
export const parseQueueReceipts = receiptRowsSchema.parse;

export function createEnqueueCancels(inherited?: ReadonlyMap<string, string>) {
  const cancelled = new Set<string>();
  let delivered = new Map<string, Receipt>();
  const trim = (handles: Set<string> | Map<string, Receipt>) => {
    while (handles.size > SETTLED_ENQUEUE_LIMIT) {
      const oldest = handles.keys().next();
      if (oldest.done) break;
      handles.delete(oldest.value);
    }
  };
  const sentId = (handle: string) => delivered.get(handle)?.id ?? inherited?.get(handle);

  return {
    receipts: () => Array.from(delivered.values()),
    wasDelivered: (sessionId: string, key: string) => Boolean(sentId(handleOf(sessionId, key))),
    restore: (rows: Receipt[] | undefined) => {
      if (rows === undefined) return delivered.clear();
      const restored = new Map<string, Receipt>();
      for (const row of rows) {
        const handle = handleOf(row.session, row.key);
        if (restored.has(handle) || (inherited?.has(handle) && inherited.get(handle) !== row.id)) {
          throw new Error('Conflicting queue receipt');
        }
        restored.set(handle, { session: row.session, key: row.key, id: row.id });
      }
      delivered = restored;
    },
    settledItemId: (sessionId: string, clientKey: string, items: KeyedItem[]): string | null | undefined => {
      const handle = handleOf(sessionId, clientKey);
      const sent = sentId(handle);
      if (sent) return sent;
      if (cancelled.delete(handle)) return null;
      return items.find((entry) => entry.clientKey === clientKey)?.id;
    },

    cancel: <T extends KeyedItem>(sessionId: string, clientKey: string, items: T[], sendingId: string | undefined): T | null => {
      const handle = handleOf(sessionId, clientKey);
      if (sentId(handle)) throw conflict('message was already sent');
      const item = items.find((entry) => entry.clientKey === clientKey);
      if (!item) {
        cancelled.add(handle);
        trim(cancelled);
        return null;
      }
      if (item.id === sendingId) throw conflict('message is being sent');
      return item;
    },

    delivered: (sessionId: string, item: KeyedItem) => {
      if (!item.clientKey) return;
      delivered.set(handleOf(sessionId, item.clientKey), { session: sessionId, key: item.clientKey, id: item.id });
      trim(delivered);
    },
  };
}

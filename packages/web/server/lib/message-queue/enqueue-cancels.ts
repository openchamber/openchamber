const CLIENT_KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
const SETTLED_ENQUEUE_LIMIT = 500;

type KeyedItem = { id: string; clientKey?: string };

export const isClientKey = (value: string) => CLIENT_KEY_PATTERN.test(value);

export const parseClientKey = (value: string) => {
  if (!isClientKey(value)) throw new TypeError('clientKey is invalid');
  return value;
};

const conflict = (message: string) => Object.assign(new Error(message), { status: 409 });

export function createEnqueueCancels() {
  const cancelled = new Set<string>();
  const delivered = new Set<string>();
  const handleOf = (sessionId: string, clientKey: string) => `${sessionId}\0${clientKey}`;
  const remember = (handles: Set<string>, handle: string) => {
    handles.add(handle);
    for (const oldest of handles) {
      if (handles.size <= SETTLED_ENQUEUE_LIMIT) break;
      handles.delete(oldest);
    }
  };

  return {
    settledItemId: (sessionId: string, clientKey: string, items: KeyedItem[]): string | null | undefined => {
      if (cancelled.delete(handleOf(sessionId, clientKey))) return null;
      return items.find((entry) => entry.clientKey === clientKey)?.id;
    },

    cancel: <T extends KeyedItem>(sessionId: string, clientKey: string, items: T[], sendingId: string | undefined): T | null => {
      const handle = handleOf(sessionId, clientKey);
      if (delivered.has(handle)) throw conflict('message was already sent');
      const item = items.find((entry) => entry.clientKey === clientKey);
      if (!item) {
        remember(cancelled, handle);
        return null;
      }
      if (item.id === sendingId) throw conflict('message is being sent');
      return item;
    },

    delivered: (sessionId: string, item: KeyedItem) => {
      if (item.clientKey) remember(delivered, handleOf(sessionId, item.clientKey));
    },
  };
}

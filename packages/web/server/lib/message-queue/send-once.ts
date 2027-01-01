import { z } from 'zod';
import { isRecord } from '../shared/object-guards.js';
import type { JsonValue } from '../shared/json-values.js';
import { isAdmitted } from './queued-compact.js';
import { failureMessage } from './send-failures.js';
import type { QueuedContextPart, QueuedItem, SessionQueue } from './runtime.js';

const NOT_CONNECTED_CODES = new Set<unknown>(['ECONNREFUSED', 'ENOTFOUND', 'ConnectionRefused']);
const GATEWAY_STATUSES = new Set([502, 503, 504]);

export const isNeverConnected = z.unknown().transform((error) => [error, isRecord(error) ? error.cause : undefined]
  .some((entry) => isRecord(entry) && NOT_CONNECTED_CODES.has(entry.code))).parse;

export const isGatewayStatus = (status: number) => GATEWAY_STATUSES.has(status);

export const toContextMessages = (part: QueuedContextPart) => {
  const body = { text: part.text, resume: false };
  if (part.kind !== 'context') return [part.id ? { ...body, id: part.id } : body];
  const withMetadata = part.metadata ? { ...body, metadata: part.metadata } : body;
  return part.instructions
    ? [{ text: part.instructions, resume: false }, withMetadata]
    : [withMetadata];
};

type OpenCodeRead = (route: string) => Promise<JsonValue | undefined>;

const httpError = (message: string, status: number) => Object.assign(new Error(message), { status });

const asking = <T>(answer: Promise<T>) => answer.catch((error) => {
  throw httpError(failureMessage(error), 502);
});

export const alreadyReceived = () => httpError('OpenCode has already received this message', 410);

export const sendByHand = async (
  queue: () => SessionQueue | undefined,
  itemId: string | undefined,
  deliver: (row: QueuedItem) => Promise<void | boolean>,
) => {
  const row = queue()?.items.find((entry) => entry.id === itemId && entry.unanswered && !entry.scheduledTask);
  if (!row) throw httpError('queued message not found', 404);
  const admitted = await asking(deliver(row));
  if (admitted) throw alreadyReceived();
  if (admitted === undefined) throw httpError('message was not sent', queue()?.items.includes(row) ? 409 : 404);
};

export function createSendOnce(persist: () => Promise<void>) {
  const setAside = new WeakSet<QueuedItem>();

  const lookUp = async (sessionId: string, item: QueuedItem, request: OpenCodeRead) =>
    item.promptId !== undefined && isAdmitted(`/api/session/${encodeURIComponent(sessionId)}`, 'user', item.promptId, request);

  return {
    lookUp,

    nextItem: (queue: SessionQueue | undefined) => queue?.items.find((item) => !setAside.has(item)) ?? queue?.items[0],

    heldBehind: (queue: SessionQueue | undefined) => queue?.items.every((item) => setAside.has(item)) ? queue.items.slice(1) : [],

    admitted: async (sessionId: string, item: QueuedItem, request: OpenCodeRead, byUser: boolean) => {
      if (item.unanswered) setAside.add(item);
      if (await lookUp(sessionId, item, request)) return true;
      if (item.unanswered && !byUser) throw new Error('OpenCode may have received an earlier attempt and does not hold the message, so it is not sent again');
      return false;
    },

    received: async (sessionId: string, queue: SessionQueue | undefined, itemId: string | undefined, readFrom: (directory: string) => OpenCodeRead) => {
      const row = queue?.items.find((entry) => entry.id === itemId && entry.unanswered);
      return Boolean(queue && row && await asking(lookUp(sessionId, row, readFrom(queue.directory))));
    },

    post: async (item: QueuedItem, request: (onLost: () => void) => Promise<void>) => {
      let lost = item.unanswered === true;
      item.unanswered = true;
      try {
        await persist();
        await request(() => {
          lost = true;
        });
      } catch (error) {
        if (!lost) {
          delete item.unanswered;
          await persist().catch(() => undefined);
        }
        throw error;
      }
    },
  };
}

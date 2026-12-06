import path from 'node:path';

import { z } from 'zod';

import { NODE_ID, readJson, writePrivate } from './registry.js';

const recipientSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('session'), sessionId: z.string().min(1) }),
  z.object({ kind: z.literal('workflow-agent'), runId: z.string().min(1), agentKey: z.string().min(1) }),
]);

const delegationSchema = z.object({
  sessionId: z.string().min(1),
  nodeId: z.string().regex(NODE_ID),
  parentSessionId: z.string().min(1),
  recipient: recipientSchema,
  title: z.string().optional(),
  createdAt: z.string(),
  closedAt: z.string().nullable(),
  closingAcks: z.array(z.string()).optional(),
  owned: z.literal(false).optional(),
  returnResult: z.literal(false).optional(),
  awaitingFinal: z.literal(true).optional(),
});

const fileSchema = z.object({ version: z.literal(1), delegations: z.array(z.unknown()) });

type DelegationRecord = z.infer<typeof delegationSchema>;

const CLOSED_KEEP_MS = 7 * 24 * 60 * 60_000;
const FINAL_WAIT_MS = 10 * 60_000;

export function createDelegations({ directory, now = Date.now, logger = console }: {
  directory: string;
  now?: () => number;
  logger?: { warn?: (message: string) => void };
}) {
  const file = path.join(directory, 'delegations.json');
  let items: DelegationRecord[] = [];
  let loading: Promise<void> | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const load = () => {
    loading ??= readJson(file).then((raw) => {
      if (raw === null) return;
      const stored = fileSchema.safeParse(raw);
      if (!stored.success) {
        logger.warn?.('[nodes] the delegation registry could not be read; it starts empty');
        return;
      }
      items = stored.data.delegations.flatMap((entry) => {
        const parsed = delegationSchema.safeParse(entry);
        return parsed.success ? [parsed.data] : [];
      });
    }, (error: Error) => {
      loading = null;
      throw error;
    });
    return loading;
  };

  const change = <Result,>(work: (current: DelegationRecord[]) => { next: DelegationRecord[]; result: Result }) => {
    const run = queue.then(async () => {
      await load();
      const { next, result } = work(items);
      const kept = next.filter((entry) => entry.closedAt === null || entry.closingAcks?.length || now() - Date.parse(entry.closedAt) < CLOSED_KEEP_MS);
      await writePrivate(file, { version: 1, delegations: kept });
      items = kept;
      return result;
    });
    queue = run.catch(() => undefined);
    return run;
  };

  const add = (delegation: Omit<DelegationRecord, 'createdAt' | 'closedAt'>) => change((current) => {
    const entry: DelegationRecord = { ...delegation, createdAt: new Date(now()).toISOString(), closedAt: null };
    return { next: [...current.filter((existing) => !(existing.nodeId === entry.nodeId && existing.sessionId === entry.sessionId)), entry], result: entry };
  });

  const close = (nodeId: string, sessionId: string, acknowledged = false) => change((current) => ({
    next: current.map((entry) => {
      if (entry.nodeId !== nodeId || entry.sessionId !== sessionId) return entry;
      const { closingAcks: _, awaitingFinal: _awaitingFinal, ...record } = entry;
      return { ...(acknowledged ? record : entry), closedAt: entry.closedAt ?? new Date(now()).toISOString() };
    }),
    result: undefined,
  }));

  const closeDeleted = (nodeId: string, sessionId: string) => change((current) => ({
    next: current.map((entry) => {
      if (entry.nodeId !== nodeId || entry.sessionId !== sessionId || entry.closedAt !== null) return entry;
      const closed: DelegationRecord = { ...entry, closedAt: new Date(now()).toISOString() };
      if (entry.returnResult !== false) closed.awaitingFinal = true;
      return closed;
    }),
    result: undefined,
  }));

  const enableDelivery = (nodeId: string, sessionId: string) => change((current) => ({
    next: current.map((entry) => {
      if (entry.nodeId !== nodeId || entry.sessionId !== sessionId || entry.closedAt !== null) return entry;
      const { returnResult: _, ...record } = entry;
      return record;
    }),
    result: undefined,
  }));

  const find = (nodeId: string, sessionId: string) => items.find((entry) => entry.nodeId === nodeId && entry.sessionId === sessionId && entry.closedAt === null) ?? null;

  const markClosing = (nodeId: string, sessionId: string, ackId: string) => change((current) => ({
    next: current.map((entry) => entry.nodeId === nodeId && entry.sessionId === sessionId
      ? { ...entry, closingAcks: [...new Set([...(entry.closingAcks ?? []), ackId])] }
      : entry),
    result: undefined,
  }));

  return {
    load,
    add,
    close,
    closeDeleted,
    enableDelivery,
    markClosing,
    pendingCloses: (nodeId: string) => items.flatMap((entry) =>
      entry.nodeId === nodeId && entry.closingAcks?.length ? [{ sessionId: entry.sessionId, ids: entry.closingAcks }] : []),
    find,
    nodeOf: (sessionId: string) => items.findLast((entry) => entry.sessionId === sessionId)?.nodeId ?? null,
    openFor: (nodeId: string) => items.filter((entry) => entry.nodeId === nodeId && (entry.closedAt === null
      ? entry.returnResult !== false
      : entry.awaitingFinal && now() - Date.parse(entry.closedAt) < FINAL_WAIT_MS)),
    ownedBy: (parentSessionId: string) => items.filter((entry) => entry.closedAt === null && entry.owned !== false && entry.recipient.kind === 'session' && entry.parentSessionId === parentSessionId),
    forgetNode: (nodeId: string) => change((current) => ({ next: current.filter((entry) => entry.nodeId !== nodeId), result: undefined })),
  };
}

export type Delegations = ReturnType<typeof createDelegations>;

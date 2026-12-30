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
  owned: z.literal(false).optional(),
  returnResult: z.literal(false).optional(),
  deliveryProblemAt: z.number().optional(),
});

const fileSchema = z.object({ version: z.literal(1), delegations: z.array(z.unknown()) });

type DelegationRecord = z.infer<typeof delegationSchema>;

const CLOSED_KEEP_MS = 7 * 24 * 60 * 60_000;

export function createDelegations({ directory, now = Date.now, logger = console }: {
  directory: string;
  now?: () => number;
  logger?: { warn?: (message: string) => void };
}) {
  const file = path.join(directory, 'delegations.json');
  let items: DelegationRecord[] = [];
  let team: DelegationRecord[] = [];
  const open = new Map<string, DelegationRecord>();
  const commit = (records: DelegationRecord[]) => {
    items = records;
    team = records.filter(entry => entry.owned !== false && entry.recipient.kind === 'session');
    open.clear();
    for (const entry of records) {
      if (entry.closedAt !== null) continue;
      const key = `${entry.nodeId}:${entry.sessionId}`;
      if (!open.has(key)) open.set(key, entry);
    }
  };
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
      commit(stored.data.delegations.flatMap((entry) => {
        const parsed = delegationSchema.safeParse(entry);
        return parsed.success ? [parsed.data] : [];
      }));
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
      const kept = next.filter((entry) => entry.closedAt === null || now() - Date.parse(entry.closedAt) < CLOSED_KEEP_MS);
      await writePrivate(file, { version: 1, delegations: kept });
      commit(kept);
      return result;
    });
    queue = run.catch(() => undefined);
    return run;
  };

  const add = (delegation: Omit<DelegationRecord, 'createdAt' | 'closedAt'>) => change((current) => {
    const entry: DelegationRecord = { ...delegation, createdAt: new Date(now()).toISOString(), closedAt: null };
    return { next: [...current.filter((existing) => !(existing.nodeId === entry.nodeId && existing.sessionId === entry.sessionId)), entry], result: entry };
  });

  const close = (nodeId: string, sessionId: string) => change((current) => ({
    next: current.map((entry) => (entry.nodeId === nodeId && entry.sessionId === sessionId && entry.closedAt === null
      ? { ...entry, closedAt: new Date(now()).toISOString() }
      : entry)),
    result: undefined,
  }));

  const reopen = (nodeId: string, sessionId: string) => change((current) => ({
    next: current.map((entry) => (entry.nodeId === nodeId && entry.sessionId === sessionId ? { ...entry, closedAt: null } : entry)),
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

  const find = (nodeId: string, sessionId: string) => open.get(`${nodeId}:${sessionId}`) ?? null;

  const deliveryFailed = (nodeId: string, sessionId: string, parent: string) => change(current => ({
    next: current.map(entry => entry.nodeId === nodeId && entry.sessionId === sessionId && entry.parentSessionId === parent
      ? { ...entry, deliveryProblemAt: now() } : entry),
    result: undefined,
  }));

  const deliveryRestored = (record: DelegationRecord) => change(current => ({
    next: current.map(entry => {
      if (entry !== record) return entry;
      const { deliveryProblemAt: _, returnResult: _silent, ...rest } = entry;
      return rest;
    }),
    result: undefined,
  }));

  const findClosed = (nodeId: string, sessionId: string) => items.find((entry) => entry.nodeId === nodeId && entry.sessionId === sessionId
    && entry.closedAt !== null && now() - Date.parse(entry.closedAt) < CLOSED_KEEP_MS) ?? null;

  return {
    load,
    add,
    close,
    reopen,
    enableDelivery,
    deliveryFailed,
    deliveryRestored,
    find,
    findClosed,
    team: () => team,
    nodeOf: (sessionId: string) => items.findLast((entry) => entry.sessionId === sessionId)?.nodeId ?? null,
    openFor: (nodeId: string) => items.filter((entry) => entry.nodeId === nodeId && entry.closedAt === null && entry.returnResult !== false),
    ownedBy: (parentSessionId: string) => items.filter((entry) => entry.closedAt === null && entry.owned !== false && entry.recipient.kind === 'session' && entry.parentSessionId === parentSessionId),
  };
}

export type Delegations = ReturnType<typeof createDelegations>;

import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { NODE_ID, readJson, writePrivate } from './registry.js';
import type * as API from '../../../contracts/lib/nodes/delegations.js';
export type { Delegations } from '../../../contracts/lib/nodes/delegations.js';

const id = z.string().min(1);
const recipient = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('session'), sessionId: id }),
  z.object({ kind: z.literal('workflow-agent'), runId: id, agentKey: id }),
]);
const row = z.object({
  sessionId: id, nodeId: z.string().regex(NODE_ID), parentSessionId: id, recipient,
  title: z.string().optional(), createdAt: z.string(), closedAt: z.string().nullable(),
  owned: z.literal(false).optional(), returnResult: z.literal(false).optional(),
  deliveryProblemAt: z.number().optional(),
});
const document = z.object({ version: z.literal(1), delegations: z.array(z.unknown()) });
type Row = z.output<typeof row>;
const index = binding<(records: Row[], open: Map<string, Row>) => Row[]>('spaces.delegationIndex');
export const createDelegations: typeof API.createDelegations = ({ directory, now = Date.now, logger = console }) => {
  const file = join(directory, 'delegations.json');
  const open = new Map<string, Row>();
  const recent = (at: string) => now() - Date.parse(at) < 604800000;
  let records: Row[] = [];
  let team: Row[] = [];
  function commit(next: Row[]) {
    records = next;
    team = index(next, open);
  }
  let loading: Promise<void> | null = null;
  function load() {
    loading ??= readJson(file).then(raw => {
      if (raw === null) return;
      const parsed = document.safeParse(raw).data;
      if (!parsed) {
        logger.warn?.('[nodes] the delegation registry could not be read; it starts empty');
        return;
      }
      commit(parsed.delegations.flatMap(value => {
        const valid = row.safeParse(value);
        return valid.success ? [valid.data] : [];
      }));
    }, error => { loading = null; throw error; });
    return loading;
  }
  let pending: Promise<void> = Promise.resolve();
  function change<T>(work: () => [Row[], T]) {
    const task = pending.then(async () => {
      await load();
      const [next, result] = work();
      const kept = next.filter(entry => entry.closedAt === null || recent(entry.closedAt));
      await writePrivate(file, { version: 1, delegations: kept });
      commit(kept);
      return result;
    });
    pending = task.then(() => undefined, () => undefined);
    return task;
  }
  const update = (node: string, session: string, edit: (record: Row) => Row) => change<undefined>(() => [
    records.map(item => item.nodeId === node && item.sessionId === session ? edit(item) : item), undefined,
  ]);
  return {
    load,
    add: input => change<Row>(() => {
      const record = { ...input, createdAt: new Date(now()).toISOString(), closedAt: null };
      return [[...records.filter(item => item.nodeId !== input.nodeId || item.sessionId !== input.sessionId), record], record];
    }),
    close: (node, session) => update(node, session, item =>
      item.closedAt === null ? { ...item, closedAt: new Date(now()).toISOString() } : item),
    reopen: (node, session) => update(node, session, item => ({ ...item, closedAt: null })),
    enableDelivery: (node, session) => update(node, session, item => {
      if (item.closedAt !== null) return item;
      const { returnResult: _flag, ...updated } = item;
      return updated;
    }),
    deliveryFailed: (node, session, parent) => update(node, session, item =>
      item.parentSessionId === parent ? { ...item, deliveryProblemAt: now() } : item),
    deliveryRestored: record => update(record.nodeId, record.sessionId, item => {
      if (item !== record) return item;
      const { deliveryProblemAt: _problem, returnResult: _silent, ...restored } = item;
      return restored;
    }),
    find: (node, session) => open.get(`${node}:${session}`) ?? null,
    findClosed: (node, session) => records.find(item => item.nodeId === node && item.sessionId === session &&
      item.closedAt !== null && recent(item.closedAt)) ?? null,
    team: () => team,
    nodeOf: session => records.findLast(item => item.sessionId === session)?.nodeId ?? null,
    openFor: node => records.filter(item => item.nodeId === node && item.closedAt === null && item.returnResult !== false),
    ownedBy: session => records.filter(item => item.closedAt === null && item.owned !== false &&
      item.recipient.kind === 'session' && item.parentSessionId === session),
  };
};

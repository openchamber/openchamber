import { z } from 'zod';
import { outboxEntrySchema } from '../node-self/outbox.js';
import { failureCode } from './errors.js';
import type * as API from '../../../contracts/lib/nodes/outbox-reader.js';
export type { Delivery } from '../../../contracts/lib/nodes/outbox-reader.js';

const page = z.object({ entries: z.array(z.unknown()), next: z.string().nullish() });
const confirmation = z.object({ acknowledged: z.number().int().nonnegative() });
const route = '/api/openchamber/node/outbox';
const explain = <T>(error: T) => failureCode(error) ?? (error instanceof Error ? error.message : 'error');
export const createOutboxReader: typeof API.createOutboxReader = ({
  host, delegations, pendingWorkflowNodes, callJson, deliver, intervalMs = 60000,
  logger = console, setTimer = setInterval, clearTimer = clearInterval,
}) => {
  const active = new Map<string, Promise<void>>();
  const queued = new Set<string>();
  let closed = false;
  async function collect(id: string) {
    const node = (await host.known()).find(item => item.id === id);
    if (!node || closed) return;
    await delegations.load();
    let after: string | null = null;
    do {
      const path: string = after === null ? route : `${route}?after=${encodeURIComponent(after)}`;
      const data = page.safeParse(await callJson(id, { method: 'GET', path, timeoutMs: 15000 })).data;
      if (!data) throw new Error('the outbox answer is not a list');
      const ids: string[] = [];
      const finished = new Set<string>();
      try {
        for (const raw of data.entries) {
          const entry = outboxEntrySchema.safeParse(raw).data;
          if (!entry || closed) continue;
          const result = await deliver(entry, node).catch(error => {
            logger.warn?.(`[nodes] could not deliver result ${entry.id}: ${explain(error)}`);
            return 'skipped';
          });
          if (result === 'skipped') continue;
          ids.push(entry.id);
          if (entry.final || result === 'parent-gone') finished.add(entry.sessionId);
        }
      } finally {
        if (ids.length) {
          const ack = await callJson(id, { method: 'POST', path: `${route}/ack`, body: { ids }, timeoutMs: 15000 });
          if (!confirmation.safeParse(ack).success) throw new Error('the machine did not confirm the outbox acknowledgement');
        }
        for (const session of finished) await delegations.close(id, session);
      }
      after = data.next ?? null;
    } while (after !== null && !closed);
  }
  function drain(id: string): Promise<void> {
    const pending = active.get(id);
    if (pending) { queued.add(id); return pending; }
    const result = collect(id).catch(error => {
      logger.warn?.(`[nodes] the results of machine ${id} could not be collected: ${explain(error)}`);
    }).finally(() => {
      active.delete(id);
      if (queued.delete(id) && !closed) void drain(id);
    });
    active.set(id, result);
    return result;
  }
  async function sweep() {
    await delegations.load();
    const waiting = await pendingWorkflowNodes?.();
    const pending = [];
    for (const { id } of await host.known()) {
      if (!waiting?.has(id) && !delegations.openFor(id).length) continue;
      host.want(id);
      if (host.reachOf(id) === 'online') pending.push(drain(id));
    }
    await Promise.all(pending);
  }
  const timer = setTimer(() => { void sweep().catch(() => undefined); }, intervalMs);
  timer.unref?.();
  return { drain, sweep, close() { closed = true; clearTimer(timer); } };
};

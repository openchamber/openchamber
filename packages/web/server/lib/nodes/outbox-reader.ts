import { z } from 'zod';

import { outboxEntrySchema } from '../node-self/outbox.js';
import type { OutboxEntry } from '../node-self/outbox.js';
import type { JsonValue } from '../event-stream/contracts.js';
import type { Delegations } from './delegations.js';
import { failureCode } from './errors.js';
import type { NodeReach } from './host.js';
import type { NodeRecord } from './registry.js';

const OUTBOX_DRAIN_INTERVAL_MS = 60_000;
const OUTBOX_TIMEOUT_MS = 15_000;

const listSchema = z.object({ entries: z.array(z.unknown()), next: z.string().nullable().optional() });
const ackSchema = z.object({ acknowledged: z.number().int().nonnegative() });

export type Delivery = 'delivered' | 'parent-gone' | 'skipped';

interface OutboxReaderHost {
  known(): Promise<NodeRecord[]>;
  reachOf(nodeId: string): NodeReach | null;
  want(nodeId: string): void;
}

export function createOutboxReader({ host, delegations, callJson, deliver, intervalMs = OUTBOX_DRAIN_INTERVAL_MS, logger = console, setTimer = setInterval, clearTimer = clearInterval }: {
  host: OutboxReaderHost;
  delegations: Pick<Delegations, 'openFor' | 'close' | 'load' | 'markClosing' | 'pendingCloses'>;
  callJson: (nodeId: string, request: { method: string; path: string; body?: { ids: string[] }; timeoutMs: number }) => Promise<JsonValue | null>;
  deliver: (entry: OutboxEntry, node: NodeRecord) => Promise<Delivery>;
  intervalMs?: number;
  logger?: { warn?: (message: string) => void };
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearTimer?: (timer: ReturnType<typeof setInterval>) => void;
}) {
  const running = new Map<string, Promise<void>>();
  const again = new Set<string>();
  let closed = false;

  const ack = async (nodeId: string, ids: string[]) => {
    const answer = await callJson(nodeId, { method: 'POST', path: '/api/openchamber/node/outbox/ack', body: { ids }, timeoutMs: OUTBOX_TIMEOUT_MS });
    if (!ackSchema.safeParse(answer).success) throw new Error('the machine did not confirm the outbox acknowledgement');
  };

  const drainOnce = async (nodeId: string) => {
    const node = (await host.known()).find((entry) => entry.id === nodeId);
    if (!node || closed) return;
    await delegations.load();
    for (const pending of delegations.pendingCloses(nodeId)) {
      await ack(nodeId, pending.ids);
      await delegations.close(nodeId, pending.sessionId, true);
    }
    let cursor: string | null = null;
    const seen = new Set<string>();
    do {
      const path = '/api/openchamber/node/outbox' + (cursor === null ? '' : `?after=${encodeURIComponent(cursor)}`);
      const listed = listSchema.safeParse(await callJson(nodeId, { method: 'GET', path, timeoutMs: OUTBOX_TIMEOUT_MS }));
      if (!listed.success) throw new Error('the outbox answer is not a list');
      const handled: string[] = [];
      const finished = new Set<string>();
      try {
        for (const raw of listed.data.entries) {
          const entry = outboxEntrySchema.safeParse(raw);
          if (!entry.success || closed) continue;
          const { id, sessionId, final } = entry.data;
          const delivery = await deliver(entry.data, node).catch((error: Error) => {
            logger.warn?.(`[nodes] could not deliver result ${id}: ${failureCode(error) ?? (error instanceof Error ? error.message : 'error')}`);
            return 'skipped' as const;
          });
          if (delivery === 'skipped') continue;
          if (final || delivery === 'parent-gone') {
            await delegations.markClosing(nodeId, sessionId, id);
            finished.add(sessionId);
          }
          handled.push(id);
        }
      } finally {
        if (handled.length > 0) await ack(nodeId, handled);
        for (const sessionId of finished) await delegations.close(nodeId, sessionId, true);
      }
      cursor = listed.data.next ?? null;
      if (cursor === null || seen.has(cursor)) return;
      seen.add(cursor);
    } while (!closed);
  };

  const drain = (nodeId: string): Promise<void> => {
    const current = running.get(nodeId);
    if (current) {
      again.add(nodeId);
      return current;
    }
    const run = drainOnce(nodeId)
      .catch((error) => logger.warn?.(`[nodes] the results of machine ${nodeId} could not be collected: ${failureCode(error) ?? (error instanceof Error ? error.message : 'error')}`))
      .finally(() => {
        running.delete(nodeId);
        if (again.delete(nodeId) && !closed) void drain(nodeId);
      });
    running.set(nodeId, run);
    return run;
  };

  const sweep = async () => {
    await delegations.load();
    for (const node of await host.known()) {
      if (delegations.openFor(node.id).length === 0 && delegations.pendingCloses(node.id).length === 0) continue;
      host.want(node.id);
      if (host.reachOf(node.id) === 'online') void drain(node.id);
    }
  };

  const timer = setTimer(() => { void sweep().catch(() => undefined); }, intervalMs);
  timer.unref?.();

  return {
    drain,
    sweep,
    close() {
      closed = true;
      clearTimer(timer);
    },
  };
}

import { z } from 'zod';
import { binding } from '../../native.js';
import { OPERATOR_CHILD_KIND } from '../session-lineage.js';
import type * as API from '../../../contracts/lib/agent-context/compaction.js';

export const LEAD_CONTEXT_TOKENS = 160000;
const sessionID = z.string();
const event = z.discriminatedUnion('type', [
  z.object({ type: z.enum(['session.deleted', 'session.compaction.ended']), data: z.object({ sessionID }) }),
  z.object({ type: z.literal('session.step.ended'), data: z.object({
    sessionID, finish: z.string(), tokens: z.object({ input: z.number(), cache: z.object({ read: z.number(), write: z.number() }) }),
  }) }),
]);
type AgentState = { indexed: Parameters<typeof API.createAgentCompaction>[0]['indexed']; child: string;
  now: () => number; asked: Map<string, number>; large: Set<string> };
const request = binding<(state: AgentState, key: string, data: z.infer<typeof event>['data'] | null) => boolean>('core.compactAgent');
export const createAgentCompaction: typeof API.createAgentCompaction = ({ events, indexed, compact, readSettings, now = Date.now }) => {
  const state = { now, indexed, child: OPERATOR_CHILD_KIND, asked: new Map<string, number>(), large: new Set<string>() };
  async function run(key: string) {
    try {
      if ((await readSettings()).leadsAutoCompact !== false) await compact(key);
    } catch (error) {
      console.warn(`[agent-context] could not compact ${key}:`, error instanceof Error ? error.message : String(error));
    }
  }
  const stop = events.subscribeEvent(({ payload, nodeId, spaceId }) => {
    if (nodeId || spaceId) return;
    const row = event.safeParse(payload).data;
    if (row && request(state, row.data.sessionID, row.type === 'session.step.ended' ? row.data : null)) void run(row.data.sessionID);
  });
  return { stop };
};
export const startAgentCompaction: typeof API.startAgentCompaction = ({ events, indexed, quiet, client, readSettings }) =>
  createAgentCompaction({
    events, indexed, readSettings,
    async compact(sessionID) {
      await quiet.mark(sessionID);
      try {
        const api = client(indexed(sessionID)?.directory ?? '');
        await api.session.compact({ sessionID, delivery: 'steer' }, { signal: AbortSignal.timeout(15000) });
      } catch (error) {
        quiet.unmark(sessionID);
        throw error;
      }
    },
  });

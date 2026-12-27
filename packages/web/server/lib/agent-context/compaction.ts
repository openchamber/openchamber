import { z } from 'zod';
import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { QuietCompaction } from '../event-stream/quiet-compaction.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { IndexedSession } from '../session-index/index.js';
import { OPERATOR_CHILD_KIND } from '../session-lineage.js';

export const AGENT_CONTEXT_TOKENS = 160_000;
const RETRY_MS = 10 * 60_000;

const stepSchema = z.object({
  type: z.literal('session.step.ended'),
  data: z.object({
    sessionID: z.string(), finish: z.string(),
    tokens: z.object({ input: z.number(), cache: z.object({ read: z.number(), write: z.number() }) }),
  }),
});
const endedSchema = z.object({ type: z.enum(['session.compaction.ended', 'session.deleted']), data: z.object({ sessionID: z.string() }) });

interface AgentCompactionOptions {
  events: Pick<GlobalMessageStreamHub, 'subscribeEvent'>;
  indexed: (sessionId: string) => Pick<IndexedSession, 'kind' | 'poolId' | 'leadDirectory' | 'archived'> | null | undefined;
  compact: (sessionId: string) => Promise<void>;
  readSettings: () => Promise<{ leadsAutoCompact?: unknown }>;
  now?: () => number;
}

export const createAgentCompaction = ({ events, indexed, compact, readSettings, now = Date.now }: AgentCompactionOptions) => {
  const asked = new Map<string, number>();
  const endedLarge = new Set<string>();

  const runsForAgent = (sessionId: string) => {
    const session = indexed(sessionId);
    return Boolean(session && !session.archived
      && (session.leadDirectory !== null || session.poolId || session.kind === OPERATOR_CHILD_KIND || session.kind === 'workflow-agent'));
  };

  const ask = async (sessionId: string) => {
    asked.set(sessionId, now());
    try {
      if (indexed(sessionId)?.leadDirectory != null && (await readSettings()).leadsAutoCompact === false) return;
      await compact(sessionId);
    } catch (error) {
      console.warn(`[agent-context] could not compact ${sessionId}:`, error instanceof Error ? error.message : String(error));
    }
  };

  const unsubscribe = events.subscribeEvent(({ payload, nodeId, spaceId }) => {
    if (nodeId || spaceId) return;
    const ended = endedSchema.safeParse(payload);
    if (ended.success) {
      asked.delete(ended.data.data.sessionID);
      endedLarge.delete(ended.data.data.sessionID);
      return;
    }
    const step = stepSchema.safeParse(payload);
    if (!step.success) return;
    const { sessionID, finish, tokens } = step.data.data;
    if (tokens.input + tokens.cache.read + tokens.cache.write <= AGENT_CONTEXT_TOKENS || !runsForAgent(sessionID)) return;
    if (now() - (asked.get(sessionID) ?? -Infinity) < RETRY_MS) return;
    if (finish === 'stop' && !endedLarge.has(sessionID)) {
      endedLarge.add(sessionID);
      return;
    }
    void ask(sessionID);
  });

  return { stop: unsubscribe };
};

interface AgentCompactionServerOptions extends Pick<AgentCompactionOptions, 'events' | 'readSettings'> {
  indexed: (sessionId: string) => IndexedSession | null | undefined;
  quiet: Pick<QuietCompaction, 'mark' | 'unmark'>;
  client: (directory: string) => SessionClient;
}

export const startAgentCompaction = ({ events, indexed, quiet, client, readSettings }: AgentCompactionServerOptions) => createAgentCompaction({
  events,
  indexed,
  readSettings,
  compact: async (sessionID) => {
    await quiet.mark(sessionID);
    try {
      await client(indexed(sessionID)?.directory ?? '').session.compact({ sessionID, delivery: 'steer' }, { signal: AbortSignal.timeout(15_000) });
    } catch (error) {
      quiet.unmark(sessionID);
      throw error;
    }
  },
});

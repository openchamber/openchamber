import { z } from 'zod';
import { createAreaMaps } from '../area-maps/runtime.js';
import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import { machineAgentPort, workflowAgentResults } from '../nodes/workflow-agents.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { IndexedSession } from '../session-index/index.js';
import type { SettingsDocument } from '../settings/settings-helpers.js';
import { isRecord } from '../shared/object-guards.js';
import type { createWorkflowAgentSessions } from '../workflows/agent-session.js';
import type { createWorkflowServices } from '../workflows/services.js';
import { createPoolRuntime } from './runtime.js';
import { createPoolMailbox, receivePoolKnowledge } from './mailbox.js';
import { storedId } from './names.js';

export function createPoolServer(
  dataDir: string,
  local: ReturnType<typeof createWorkflowAgentSessions>,
  workflows: ReturnType<typeof createWorkflowServices>,
  client: () => SessionClient,
  settings: () => Promise<SettingsDocument>,
  changed: Parameters<typeof createPoolRuntime>[0]['changed'],
  indexed: (sessionId: string) => Pick<IndexedSession, 'tokens' | 'cost' | 'updated'> | null | undefined = () => null,
  events?: Pick<GlobalMessageStreamHub, 'subscribeEvent'>,
  collect?: Parameters<typeof createPoolRuntime>[0]['collect'],
  landings?: Parameters<typeof createPoolRuntime>[0]['landings'],
  mayStart?: Parameters<typeof createPoolRuntime>[0]['mayStart'],
) {
  const enabled = async () => (await settings()).agentControlToolEnabled !== false;
  const mailbox = createPoolMailbox(local.postSynthetic, enabled);
  const areaMaps = createAreaMaps({ dataDir });
  const pools = createPoolRuntime({
    dataDir, areaMaps, local, machines: machineAgentPort, postSynthetic: local.postSynthetic, changed, enabled, events, collect, landings, mayStart,
    usageOf: (id, nodeId) => {
      const entry = nodeId ? null : indexed(id);
      return entry ? { tokens: entry.tokens, cost: entry.cost, updatedAt: entry.updated } : null;
    },
    ownerDirectory: async (sessionID) => {
      const owner = await client().session.get({ sessionID });
      const link = owner.metadata?.openchamber;
      if (owner.parentID || (isRecord(link) && link.kind === 'workflow-agent')) throw new Error('Only a primary session can own a squad');
      return owner.location.directory;
    },
  });
  const turns = workflowAgentResults(turn => turn.runId.startsWith('pool_')
    ? pools.receiveAgentTurn(turn) : workflows.receiveAgentTurn(turn));
  return {
    ...pools, mailbox, areaMaps,
    readCaller: (sessionID: string) => client().session.get({ sessionID }),
    async executeAction(...args: Parameters<typeof pools.executeAction>) {
      const [action, input, session] = args;
      if (session && mailbox.active(session) && await enabled()) {
        return mailbox.exchange(session, storedId(z.string().min(1).parse(input.squadId)), z.json().parse(input.squad ?? {}),
          action, z.string().optional().parse(input.poolFence), z.string().optional().parse(input.poolReportId));
      }
      return pools.executeAction(...args);
    },
    receive: receivePoolKnowledge(turns, pools, machineAgentPort, enabled),
    pendingWorkflowNodes: async () => new Set([...await workflows.pendingWorkflowNodes(), ...pools.nodes()]),
    shutdown() {
      pools.shutdown();
      return workflows.shutdown();
    },
  };
}

import { z } from 'zod';

import type { OutboxEntry } from '../node-self/outbox.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { AgentPlacement, DeliveredTurn } from '../workflows/contracts.js';
import { MACHINE_AGENT_PATH, turnFieldsSchema } from '../workflows/machine-agents.js';
import type { MachineAgentPort } from '../workflows/machine-agents.js';
import { autoCandidates, passedOverText } from './auto.js';
import type { AutoSources } from './auto.js';
import type { Delegation } from './delegation.js';
import { nodeKeyOf } from './paths.js';
import type { NodeRecord } from './registry.js';
import type { WorkflowAgentResults } from './result-delivery.js';

const CALL_TIMEOUT_MS = 120_000;
const NEW_WORK_ACTIONS: ReadonlySet<string> = new Set(['workflow-agent.start', 'workflow-agent.follow-up', 'workflow-agent.pool-reply']);

let port: MachineAgentPort | null = null;

export const machineAgentPort = () => port;
export const attachMachineAgentPort = (next: MachineAgentPort | null) => { port = next; };

const deliveredTurnOf = (entry: OutboxEntry, nodeId: string): DeliveredTurn | null => {
  if (entry.recipient.kind !== 'workflow-agent') return null;
  const fields = turnFieldsSchema.safeParse(entry.metadata.outcome);
  if (!fields.success) return null;
  const { turn, requestId, errorMessage, answer, usage } = fields.data;
  const outcome: DeliveredTurn['outcome'] = { state: entry.metadata.state, text: entry.text, errorMessage };
  if (answer) outcome.answer = answer;
  return { nodeId, requestId, runId: entry.recipient.runId, agentKey: entry.recipient.agentKey, turn, outcome, usage };
};

export const workflowAgentResults = (receive: (turn: DeliveredTurn) => Promise<boolean>): WorkflowAgentResults => async (entry, node) => {
  const delivered = deliveredTurnOf(entry, node.id);
  if (!delivered) {
    console.warn(`[nodes] could not read workflow agent result ${entry.id} from ${node.name}`);
    return 'skipped';
  }
  return await receive(delivered) ? 'delivered' : 'skipped';
};

type SlotsHolder = { slots: { total: number; busy: number; free: number } };
const freed = <Status extends SlotsHolder>(status: Status): Status => ({ ...status, slots: { ...status.slots, free: Math.max(1, status.slots.free) } });

const withFreeSlots = (sources: AutoSources): AutoSources => ({
  ...sources,
  local: async () => {
    const local = await sources.local();
    return { ...local, free: Math.max(1, local.free) };
  },
  liveOf: (nodeId) => {
    const live = sources.liveOf(nodeId);
    return live.status ? { ...live, status: freed(live.status) } : live;
  },
  askStatus: async (nodeId, timeoutMs) => {
    const status = await sources.askStatus(nodeId, timeoutMs);
    return status ? freed(status) : null;
  },
});

export function createMachineAgentPort({ host, delegation, autoSources, localName, drain }: {
  host: Pick<AutoSources, 'liveOf'> & { known(): Promise<NodeRecord[]>; isBlocked(): boolean };
  delegation: Pick<Delegation, 'resolveNodeForAgents' | 'callerIdentity' | 'projectsOf' | 'matchingFolders' | 'callJson'>;
  autoSources: Omit<AutoSources, 'nodes' | 'liveOf'>;
  localName: () => string;
  drain: (nodeId: string) => void;
}): MachineAgentPort {
  const identityOf = async (directory: string) => {
    const identity = await delegation.callerIdentity(directory);
    if (!identity) throw new OpenChamberControlError('This project has no git origin, so no machine can be matched to it', 400);
    return identity;
  };

  const placementOn = async (node: NodeRecord, identity: string): Promise<AgentPlacement> => {
    const folders = delegation.matchingFolders(await delegation.projectsOf(node.id), identity);
    const [only] = folders;
    if (folders.length === 1 && only) return { nodeId: node.id, name: node.name, directory: nodeKeyOf(node.id, only.directory) };
    if (folders.length > 1) throw new OpenChamberControlError(`${node.name} has this project in several folders, so an agent cannot pick one`, 400);
    throw new OpenChamberControlError(`${node.name} does not have this project`, 400);
  };

  return {
    candidates: async ({ target, directory, model }) => {
      if (host.isBlocked()) throw new OpenChamberControlError('The administrator turned off other machines', 403, { code: 'enterprise_mode' });
      if (target.kind === 'local') return [null];
      if (target.kind === 'node') return [await placementOn(await delegation.resolveNodeForAgents(target.node), await identityOf(directory))];
      const identity = await delegation.callerIdentity(directory).catch(() => null);
      const sources: AutoSources = { ...autoSources, nodes: host.known, liveOf: host.liveOf };
      const query = { identity, model, localName: localName(), caller: 'agent' } as const;
      const { candidates, passed } = await autoCandidates(sources, query);
      if (candidates.length === 0 && (await autoCandidates(withFreeSlots(sources), query)).candidates.length > 0) return [];
      if (candidates.length === 0) throw new OpenChamberControlError(`No machine can take this agent now. ${passedOverText(passed) || 'No machine is registered and this computer is left out of auto machine selection'}`, 503, { code: 'no_machine_free' });
      return Promise.all(candidates.map((candidate) => (candidate.kind === 'local' ? null : placementOn(candidate.node, identity ?? ''))));
    },
    call: async (nodeId, request) => {
      if (NEW_WORK_ACTIONS.has(request.action)) await delegation.resolveNodeForAgents(nodeId);
      return z.json().parse(await delegation.callJson(nodeId, { method: 'POST', path: MACHINE_AGENT_PATH, body: request, timeoutMs: CALL_TIMEOUT_MS }));
    },
    drain,
  };
}

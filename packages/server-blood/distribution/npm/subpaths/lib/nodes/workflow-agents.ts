import { z } from 'zod';
import { NODE_SQUAD_CAPABILITY, NODE_SQUAD_PEERS } from '../../machine-capabilities.js';
import { rejectAutomaticTarget } from './agent-target.js';
import { MACHINE_AGENT_PATH, turnFieldsSchema } from '../../machine-turn.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { autoCandidates, passedOverText, type AutoSources } from './auto.js';
import { failureCode } from './errors.js';
import { nodeKeyOf } from './paths.js';
import type { NodeRecord } from './registry.js';
import type * as API from '../../../contracts/lib/nodes/workflow-agents.js';

let attached: ReturnType<typeof API.machineAgentPort> = null;
export const machineAgentPort: typeof API.machineAgentPort = () => attached;
export const attachMachineAgentPort: typeof API.attachMachineAgentPort = port => { attached = port; };
export const workflowAgentResults: typeof API.workflowAgentResults = receive => async (entry, node) => {
  const { recipient, metadata } = entry;
  const data = recipient.kind === 'workflow-agent' && turnFieldsSchema.safeParse(metadata.outcome).data;
  if (!data || recipient.kind !== 'workflow-agent') {
    console.warn(`[nodes] could not read workflow agent result ${entry.id} from ${node.name}`);
    return 'skipped';
  }
  const { requestId, turn, usage, errorMessage, idleId, answer, context } = data;
  const accepted = await receive({
    nodeId: node.id, requestId, runId: recipient.runId, agentKey: recipient.agentKey, turn,
    outcome: { state: metadata.state, text: entry.text, errorMessage, ...(answer && { answer }),
      ...(idleId && { idleId }), ...(context && { context }), ...(data.leftRunning && { leftRunning: data.leftRunning }) },
    usage,
  });
  return accepted ? 'delivered' : 'skipped';
};
const starts = new Set(['workflow-agent.start', 'workflow-agent.follow-up', 'workflow-agent.pool-reply',
  'workflow-agent.pool-notice', 'workflow-agent.team-rules']);
const upgrade = (name: string) => new OpenChamberControlError(
  `Update OpenChamber on ${name} before retrying this Squad task. This machine needs support for worker reports and permissions.`,
  409, { code: 'squad_update_required' });
function ignoringCapacity(sources: AutoSources): AutoSources {
  const free = <T extends { free: number }>(slots: T) => ({ ...slots, free: Math.max(1, slots.free) });
  return {
    ...sources,
    local: async () => free(await sources.local()),
    liveOf(id) {
      const live = sources.liveOf(id);
      return live.status ? { ...live, status: { ...live.status, slots: free(live.status.slots) } } : live;
    },
    async askStatus(id, ms) {
      const status = await sources.askStatus(id, ms);
      return status ? { ...status, slots: free(status.slots) } : null;
    },
  };
}
type Legacy = Parameters<typeof API.createMachineAgentPort>[0];
type Current = Omit<Legacy, 'autoSources' | 'localName'> & { askStatus: AutoSources['askStatus'] };
type Port = ReturnType<typeof API.createMachineAgentPort>;
type PeerPort = Port & { requireCoordinator(ref: string): Promise<void> };
export function createMachineAgentPort(options: Current): PeerPort;
export function createMachineAgentPort(options: Legacy): Port;
export function createMachineAgentPort(options: Current | Legacy) {
  const { host, delegation, drain } = options;
  const current = 'askStatus' in options;
  async function check(node: NodeRecord, coordinator = false) {
    const source = current ? options : options.autoSources;
    const status = await source.askStatus(node.id, 5000).catch(() => null);
    if (!status) throw new OpenChamberControlError(`Could not check Squad support on ${node.name}. Reconnect the machine and retry.`,
      503, { code: 'squad_status_unavailable' });
    if (!status.capabilities.includes(NODE_SQUAD_CAPABILITY)) throw upgrade(node.name);
    if (coordinator && !status.capabilities.includes(NODE_SQUAD_PEERS)) {
      throw new OpenChamberControlError(
        `Update OpenChamber on ${node.name} so the coordinator can message other squads and share team facts.`,
        409, { code: 'squad_update_required' });
    }
  }
  async function place({ id, name }: NodeRecord, identity: string) {
    const folders = delegation.matchingFolders(await delegation.projectsOf(id), identity);
    const [folder] = folders;
    if (!folder) throw new OpenChamberControlError(`${name} does not have this project`, 400);
    if (folders.length > 1) throw new OpenChamberControlError(`${name} has this project in several folders, so an agent cannot pick one`, 400);
    return { nodeId: id, name, directory: nodeKeyOf(id, folder.directory) };
  }
  const port: Port = {
    drain,
    async candidates({ target, directory, model, squad, coordinator }: Parameters<Port['candidates']>[0] & { coordinator?: boolean }) {
      if (current) rejectAutomaticTarget(target);
      if (host.isBlocked()) throw new OpenChamberControlError('The administrator turned off other machines', 403, { code: 'enterprise_mode' });
      if (target.kind === 'local') return [null];
      if (target.kind === 'node') {
        const node = await delegation.resolveNodeForAgents(target.node);
        if (squad) await check(node, current && coordinator);
        const identity = await delegation.callerIdentity(directory);
        if (!identity) throw new OpenChamberControlError('This project has no git origin, so no machine can be matched to it', 400);
        return [await place(node, identity)];
      }
      if (current) throw new OpenChamberControlError('Unknown machine target', 400);
      const { autoSources, localName } = options;
      const identity = await delegation.callerIdentity(directory).catch(() => null);
      const sources = { ...autoSources, nodes: host.known, liveOf: host.liveOf };
      const query = { identity, model, localName: localName(), caller: 'agent', requiredCapability: squad ? NODE_SQUAD_CAPABILITY : undefined } as const;
      const { candidates, passed } = await autoCandidates(sources, query);
      if (!candidates.length) {
        if ((await autoCandidates(ignoringCapacity(sources), query)).candidates.length) return [];
        const reason = passedOverText(passed) || 'No machine is registered and this computer is left out of auto machine selection';
        throw new OpenChamberControlError(`No machine can take this agent now. ${reason}`, 503, { code: 'no_machine_free' });
      }
      return Promise.all(candidates.map(choice => choice.kind === 'local' ? null : place(choice.node, identity ?? '')));
    },
    async call(id, request) {
      const node = starts.has(request.action) ? await delegation.resolveNodeForAgents(id) : null;
      const squad = node && (request.action === 'workflow-agent.start' || request.action === 'workflow-agent.follow-up')
        && request.input.runId.startsWith('pool_');
      const coordinator = current && squad && 'coordinator' in request.input && request.input.coordinator === true;
      if (squad) await check(node, Boolean(coordinator));
      const body = squad ? { action: coordinator ? NODE_SQUAD_PEERS : NODE_SQUAD_CAPABILITY, input: request } : request;
      try {
        const answer = await delegation.callJson(id, { method: 'POST', path: MACHINE_AGENT_PATH, body, timeoutMs: 120000 });
        return z.json().parse(answer);
      } catch (error) {
        if (squad && failureCode(error) === 'invalid_request') throw upgrade(node.name);
        throw error;
      }
    },
  };
  return current ? { requireCoordinator: async (ref: string) => check(await delegation.resolveNodeForAgents(ref), true), ...port } : port;
}

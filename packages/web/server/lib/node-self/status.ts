import { createPendingStarts } from './pending-starts.js';
import type { MachineIcon } from './machine-icon.js';
import type { PendingStarts } from './pending-starts.js';
import type { Resources } from './resources.js';
import type { SatelliteStatus } from './satellite.js';

import { SEALED_PROJECT_FILES_CAPABILITY } from './file-seal.js';
import { NODE_AGENT_TOOLS_CAPABILITY, NODE_SCHEDULE_APPROVAL_CAPABILITY } from '../nodes/agent-actions.js';

export const NODE_UPDATE_CAPABILITY = 'node.update.v1';

export const NODE_QUOTA_CAPABILITY = 'node.quota.v1';
export const NODE_QUOTA_LIMIT_RESETS_CAPABILITY = 'node.quota-limit-resets.v1';

export const NODE_SECRET_ANSWER_CAPABILITY = 'node.secret-answer.v1';
export const NODE_SQUAD_CAPABILITY = 'node.squad.v1';
export const NODE_SQUAD_COORDINATOR = 'node.squad.coordinator.v1';
export const NODE_SQUAD_COORDINATOR_WAIT = 'node.squad.coordinator.v2';
export const NODE_SQUAD_PEERS = 'node.squad.coordinator.v3';
export const NODE_SESSION_MOVE_WORKTREE_CAPABILITY = 'node.session-move-worktree.v1';

export const NODE_CAPABILITIES = Object.freeze(['node.hub.v1', 'node.delegation.v1', 'node.satellite.v1', SEALED_PROJECT_FILES_CAPABILITY, NODE_UPDATE_CAPABILITY, NODE_QUOTA_CAPABILITY, NODE_QUOTA_LIMIT_RESETS_CAPABILITY, NODE_AGENT_TOOLS_CAPABILITY, NODE_SCHEDULE_APPROVAL_CAPABILITY, NODE_SECRET_ANSWER_CAPABILITY, NODE_SQUAD_CAPABILITY, NODE_SQUAD_COORDINATOR, NODE_SQUAD_COORDINATOR_WAIT, NODE_SQUAD_PEERS, NODE_SESSION_MOVE_WORKTREE_CAPABILITY]);

export interface LegacySlots {
  total: number;
  busy: number;
  free: number;
}

export interface NodeStatus {
  icon?: MachineIcon | undefined;
  v: 1;
  serverId: string;
  name: string;
  version: string;
  platform: string;
  capabilities: string[];
  running: number;
  resources?: Resources | undefined;
  slots: LegacySlots;
  models: string[];
  satellite: SatelliteStatus[];
  agentsOff: string[];
}

const BUSY_STATES = new Set(['busy', 'retry']);

export interface NodeStatusDependencies {
  readResources?: (confirm?: boolean) => Promise<Resources>;
  readIcon?: () => Promise<MachineIcon | undefined>;
  readServerId: () => Promise<string | null>;
  readName: () => string;
  version: string;
  platform: string;
  readSessionStates: () => Readonly<Record<string, { status: string }>>;
  readSessionParent: (sessionId: string) => Promise<string | null>;
  readModels: (confirm?: boolean) => Promise<string[]>;
  readSatellite?: () => SatelliteStatus[];
  readAgentsOff?: () => Promise<string[]>;
  reservations?: PendingStarts;
}

export function createNodeStatusReader(dependencies: NodeStatusDependencies) {
  const parents = new Map<string, string | null>();

  const parentOf = async (sessionId: string) => {
    if (parents.has(sessionId)) return parents.get(sessionId) ?? null;
    try {
      const parent = await dependencies.readSessionParent(sessionId);
      parents.set(sessionId, parent);
      return parent;
    } catch {
      return null;
    }
  };

  const reservations = dependencies.reservations ?? createPendingStarts();

  const busyIds = () => Object.entries(dependencies.readSessionStates())
      .filter(([, state]) => BUSY_STATES.has(state.status))
      .map(([sessionId]) => sessionId);

  const readLoad = async () => {
    const resolved = new Map<string, string | null>();
    let busySessions = busyIds();
    for (;;) {
      const unknown = busySessions.filter((id) => !resolved.has(id));
      if (unknown.length === 0) break;
      await Promise.all(unknown.map(async (id) => { resolved.set(id, await parentOf(id)); }));
      busySessions = busyIds();
    }
    const roots = new Set(busySessions.filter((id) => resolved.get(id) === null));
    return { running: roots.size, load: roots.size + reservations.outstanding(roots) };
  };

  const read = async (confirm = false): Promise<NodeStatus> => {
    const [{ running, load }, resources] = await Promise.all([readLoad(), dependencies.readResources?.(confirm).catch(() => undefined)]);
    return {
      resources,
      v: 1,
      serverId: (await dependencies.readServerId()) ?? '',
      name: dependencies.readName(),
      ...(dependencies.readIcon && { icon: await dependencies.readIcon() }),
      version: dependencies.version,
      platform: dependencies.platform,
      capabilities: [...NODE_CAPABILITIES],
      running,
      slots: { busy: load, total: load + 1, free: 1 },
      models: await dependencies.readModels(confirm).catch(() => []),
      satellite: dependencies.readSatellite?.() ?? [],
      agentsOff: (await dependencies.readAgentsOff?.()) ?? [],
    };
  };

  return { read, readLoad, trackStart: reservations.reserve };
}

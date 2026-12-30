import { createSlotReservations } from './slots.js';
import type { MachineIcon } from './machine-icon.js';
import type { SlotReservations } from './slots.js';
import type { SatelliteStatus } from './satellite.js';

import { SEALED_PROJECT_FILES_CAPABILITY } from './file-seal.js';
import { NODE_AGENT_TOOLS_CAPABILITY, NODE_SCHEDULE_APPROVAL_CAPABILITY } from '../nodes/agent-actions.js';

export const NODE_UPDATE_CAPABILITY = 'node.update.v1';

export const NODE_QUOTA_CAPABILITY = 'node.quota.v1';
export const NODE_QUOTA_LIMIT_RESETS_CAPABILITY = 'node.quota-limit-resets.v1';

export const NODE_SECRET_ANSWER_CAPABILITY = 'node.secret-answer.v1';
export const NODE_SQUAD_CAPABILITY = 'node.squad.v1';
export const NODE_SQUAD_COORDINATOR = 'node.squad.coordinator.v1';
export const NODE_SESSION_MOVE_WORKTREE_CAPABILITY = 'node.session-move-worktree.v1';

export const NODE_CAPABILITIES = Object.freeze(['node.hub.v1', 'node.delegation.v1', 'node.satellite.v1', SEALED_PROJECT_FILES_CAPABILITY, NODE_UPDATE_CAPABILITY, NODE_QUOTA_CAPABILITY, NODE_QUOTA_LIMIT_RESETS_CAPABILITY, NODE_AGENT_TOOLS_CAPABILITY, NODE_SCHEDULE_APPROVAL_CAPABILITY, NODE_SECRET_ANSWER_CAPABILITY, NODE_SQUAD_CAPABILITY, NODE_SQUAD_COORDINATOR, NODE_SESSION_MOVE_WORKTREE_CAPABILITY]);

const GIB = 1024 ** 3;

export interface NodeSlots {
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
  slots: NodeSlots;
  models: string[];
  satellite: SatelliteStatus[];
  agentsOff: string[];
}

const MAX_SLOTS = 64;

export const defaultSlotCount = ({ cores, totalMemoryBytes }: { cores: number; totalMemoryBytes: number }) => Math.max(
  1,
  Math.min(MAX_SLOTS, Math.floor(cores / 2), Math.floor(totalMemoryBytes / GIB / 4)),
);

const BUSY_STATES = new Set(['busy', 'retry']);

export interface NodeStatusDependencies {
  readIcon?: () => Promise<MachineIcon | undefined>;
  readServerId: () => Promise<string | null>;
  readName: () => string;
  version: string;
  platform: string;
  readSlotSetting: () => Promise<number | null>;
  machine: () => { cores: number; totalMemoryBytes: number };
  readSessionStates: () => Readonly<Record<string, { status: string }>>;
  readSessionParent: (sessionId: string) => Promise<string | null>;
  readModels: () => Promise<string[]>;
  readSatellite?: () => SatelliteStatus[];
  readAgentsOff?: () => Promise<string[]>;
  reservations?: SlotReservations;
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

  const reservations = dependencies.reservations ?? createSlotReservations();

  const busyIds = () => Object.entries(dependencies.readSessionStates())
      .filter(([, state]) => BUSY_STATES.has(state.status))
      .map(([sessionId]) => sessionId);

  const readSlots = async (): Promise<NodeSlots> => {
    const total = (await dependencies.readSlotSetting()) ?? defaultSlotCount(dependencies.machine());
    const resolved = new Map<string, string | null>();
    let busySessions = busyIds();
    for (;;) {
      const unknown = busySessions.filter((id) => !resolved.has(id));
      if (unknown.length === 0) break;
      await Promise.all(unknown.map(async (id) => { resolved.set(id, await parentOf(id)); }));
      busySessions = busyIds();
    }
    const roots = new Set(busySessions.filter((id) => resolved.get(id) === null));
    const busy = roots.size + reservations.outstanding(roots);
    return { total, busy, free: Math.max(0, total - busy) };
  };

  const read = async (): Promise<NodeStatus> => ({
    v: 1,
    serverId: (await dependencies.readServerId()) ?? '',
    name: dependencies.readName(),
    ...(dependencies.readIcon && { icon: await dependencies.readIcon() }),
    version: dependencies.version,
    platform: dependencies.platform,
    capabilities: [...NODE_CAPABILITIES],
    slots: await readSlots(),
    models: await dependencies.readModels().catch(() => []),
    satellite: dependencies.readSatellite?.() ?? [],
    agentsOff: (await dependencies.readAgentsOff?.()) ?? [],
  });

  return { read, readSlots, reserveSlot: () => reservations.reserve(readSlots) };
}

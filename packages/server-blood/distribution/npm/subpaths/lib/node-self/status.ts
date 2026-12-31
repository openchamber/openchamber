import { isPendingStarts } from '../../pending-start-marks.js';
import { binding } from '../../native.js';
import { NODE_SQUAD_CAPABILITY, NODE_SQUAD_COORDINATOR, NODE_SQUAD_COORDINATOR_WAIT, NODE_SQUAD_PEERS } from '../../machine-capabilities.js';
import { createPendingStarts, type PendingStarts } from './pending-starts.js';
import type { Resources } from './resources.js';
import { NODE_AGENT_TOOLS_CAPABILITY, NODE_SCHEDULE_APPROVAL_CAPABILITY } from '../nodes/agent-actions.js';
import { SEALED_PROJECT_FILES_CAPABILITY } from './file-seal.js';
import { createSlotReservations } from './slots.js';
import type { SlotReservations } from '../../../contracts/lib/node-self/slots.js';
import type * as API from '../../../contracts/lib/node-self/status.js';
export type { NodeStatus, NodeSlots, LegacySlots, NodeStatusDependencies } from '../../../contracts/lib/node-self/status.js';

export const NODE_UPDATE_CAPABILITY = 'node.update.v1';
export const NODE_QUOTA_CAPABILITY = 'node.quota.v1';
export const NODE_QUOTA_LIMIT_RESETS_CAPABILITY = 'node.quota-limit-resets.v1';
export const NODE_SECRET_ANSWER_CAPABILITY = 'node.secret-answer.v1';
export { NODE_SQUAD_CAPABILITY, NODE_SQUAD_COORDINATOR, NODE_SQUAD_COORDINATOR_WAIT, NODE_SQUAD_PEERS };
export const NODE_SESSION_MOVE_WORKTREE_CAPABILITY = 'node.session-move-worktree.v1';
export const NODE_CAPABILITIES = Object.freeze([
  'node.hub.v1', 'node.delegation.v1', 'node.satellite.v1', SEALED_PROJECT_FILES_CAPABILITY, NODE_UPDATE_CAPABILITY,
  NODE_QUOTA_CAPABILITY, NODE_QUOTA_LIMIT_RESETS_CAPABILITY, NODE_AGENT_TOOLS_CAPABILITY, NODE_SCHEDULE_APPROVAL_CAPABILITY,
  NODE_SECRET_ANSWER_CAPABILITY, NODE_SQUAD_CAPABILITY, NODE_SESSION_MOVE_WORKTREE_CAPABILITY,
]);
export const defaultSlotCount = binding<typeof API.defaultSlotCount>('spaces.capacity');
const usage = binding<(roots: Set<string>, reservations: SlotReservations, total: number) => API.NodeSlots>('spaces.usage');
const extended = [...NODE_CAPABILITIES.slice(0, -1), NODE_SQUAD_COORDINATOR, NODE_SQUAD_COORDINATOR_WAIT,
  NODE_SQUAD_PEERS, NODE_SESSION_MOVE_WORKTREE_CAPABILITY];
type Current = Omit<API.NodeStatusDependencies, 'readSlotSetting' | 'machine' | 'reservations' | 'readModels'> & {
  reservations?: PendingStarts;
  readModels(confirm?: boolean): Promise<string[]>;
} & ({ readSlotSetting?: never; readResources?(confirm?: boolean): Promise<Resources> }
  | { readSlotSetting?: API.NodeStatusDependencies['readSlotSetting']; readResources(confirm?: boolean): Promise<Resources> }
  | { readSlotSetting?: API.NodeStatusDependencies['readSlotSetting']; machine?: API.NodeStatusDependencies['machine']; readResources?: never;
    reservations: PendingStarts });
const isCurrent = (deps: Current | API.NodeStatusDependencies): deps is Current =>
  !deps.readSlotSetting || 'readResources' in deps && Boolean(deps.readResources) || isPendingStarts(deps.reservations);
type Reader = {
  read(confirm?: boolean): Promise<API.NodeStatus & { running: number }>;
  readLoad(): Promise<{ running: number; load: number }>; trackStart: PendingStarts['reserve'];
};
export function createNodeStatusReader(deps: Current): Reader;
export function createNodeStatusReader(deps: API.NodeStatusDependencies): ReturnType<typeof API.createNodeStatusReader>;
export function createNodeStatusReader(deps: Current | API.NodeStatusDependencies): Reader | ReturnType<typeof API.createNodeStatusReader> {
  const known = new Map<string, string | null>();
  const roots = async () => {
    const resolved = new Map<string, string | null>();
    for (;;) {
      const active = Object.entries(deps.readSessionStates()).flatMap(([id, state]) =>
        state.status === 'busy' || state.status === 'retry' ? [id] : []);
      const missing = active.filter(id => !resolved.has(id));
      if (!missing.length) return new Set(active.filter(id => resolved.get(id) === null));
      await Promise.all(missing.map(async id => {
        try {
          if (!known.has(id)) known.set(id, await deps.readSessionParent(id));
          resolved.set(id, known.get(id) ?? null);
        } catch { resolved.set(id, null); }
      }));
    }
  };
  if (isCurrent(deps)) {
    const pending = deps.reservations ?? createPendingStarts();
    const readLoad = async () => {
      const active = await roots();
      return { running: active.size, load: active.size + pending.outstanding(active) };
    };
    const read: Reader['read'] = async (confirm = false) => {
      const [{ running, load }, resources] = await Promise.all([readLoad(), deps.readResources?.(confirm).catch(() => undefined)]);
      return {
        resources, v: 1 as const, serverId: await deps.readServerId() ?? '', name: deps.readName(),
        ...(deps.readIcon && { icon: await deps.readIcon() }), version: deps.version, platform: deps.platform,
        capabilities: [...extended], running, slots: { busy: load, total: load + 1, free: 1 },
        models: await deps.readModels(confirm).catch(() => []), satellite: deps.readSatellite?.() ?? [],
        agentsOff: await deps.readAgentsOff?.() ?? [],
      };
    };
    return { read, readLoad, trackStart: pending.reserve };
  }
  const slots = deps.reservations ?? createSlotReservations();
  const readSlots = async () => {
    const total = await deps.readSlotSetting() ?? defaultSlotCount(deps.machine());
    return usage(await roots(), slots, total);
  };
  return {
    readSlots, reserveSlot: () => slots.reserve(readSlots),
    read: async (): Promise<API.NodeStatus> => ({
      v: 1, serverId: await deps.readServerId() ?? '', name: deps.readName(),
      ...(deps.readIcon && { icon: await deps.readIcon() }),
      version: deps.version, platform: deps.platform, capabilities: [...NODE_CAPABILITIES],
      slots: await readSlots(), models: await deps.readModels().catch(() => []),
      satellite: deps.readSatellite?.() ?? [], agentsOff: await deps.readAgentsOff?.() ?? [],
    }),
  };
}

import { createNodeSessions, atSamePathInRepository } from '@openchamber/web/server/lib/nodes/sessions.js';
import { createNodeEventSources, type NodeEventsHost, type NodeUiEvent } from '@openchamber/web/server/lib/nodes/events.js';
import { createNodeDispatcher, nodeRouteOf, type NodeDispatcherNodes } from '@openchamber/web/server/lib/nodes/dispatcher.js';
import { composeSocketAdmission, createNodeSockets } from '@openchamber/web/server/lib/nodes/sockets.js';
import { createNodesHost, type NodesHost, type NodeView } from '@openchamber/web/server/lib/nodes/host.js';
import { registerNodesRoutes } from '@openchamber/web/server/lib/nodes/http.js';
import { createMachineWork } from '@openchamber/web/server/lib/nodes/machine-work.js';
import { createDelegations, type Delegations } from '@openchamber/web/server/lib/nodes/delegations.js';
import { createDraftChooser } from '@openchamber/web/server/lib/nodes/draft-chooser.js';
import { createMachinesRuntime, machineWork, type MachinesExtension } from '@openchamber/web/server/lib/nodes/wiring.js';
import { createSatelliteRuntime, satelliteStartDirectory } from '@openchamber/web/server/lib/nodes/satellites-wiring.js';
import { createNodeRegistry, type NodeRecord } from '@openchamber/web/server/lib/nodes/registry.js';
import { createNodeStatusReader, type NodeStatusDependencies } from '@openchamber/web/server/lib/node-self/status.js';
import { createSlotReservations } from '@openchamber/web/server/lib/node-self/slots.js';
import { createPendingStarts } from '@openchamber/web/server/lib/node-self/pending-starts.js';
import { createOpenChamberControlService } from '@openchamber/web/server/lib/openchamber-control/service.js';
import type { MachineWork } from '@openchamber/web/server/lib/openchamber-control/remote-children.js';
import { disconnectHostGuest } from '@openchamber/web/server/lib/guests/host-session.js';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
const same = <T extends true>(_: T) => undefined;
type Control = Parameters<typeof createOpenChamberControlService>[0];
type Runtime = Parameters<typeof createMachinesRuntime>[0];
type Work = Parameters<typeof createMachineWork>[0];
type Routes = Parameters<typeof registerNodesRoutes>[1];

export async function released(options: Omit<Runtime, 'writeSlotSetting'>, routes: Routes, base: Pick<Work, 'host' | 'delegation' | 'delegations' | 'holderOf' | 'isHubSession' | 'localName' | 'blockedMessage' | 'reread'>,
  sources: Parameters<typeof createMachineWork>[0]['autoSources'], reserve: NonNullable<Work['reserveLocalSlot']>) {
  const runtime = createMachinesRuntime({ ...options, writeSlotSetting: async (total: number) => { total.toFixed(); } });
  await runtime.start();
  runtime.close();
  if (sources) {
    const { route } = createMachineWork({ ...base, autoSources: sources, reserveLocalSlot: reserve });
    const answer = await route('session.create', { target: { kind: 'auto' } }, { contextSessionId: null, contextDirectory: null }, async () => 7);
    same<Equal<typeof answer, number | object>>(true);
  }
  const { setSlots: _slots, ...current } = routes;
  return { routes: { ...current, setSlots: async (_node: string, _total: number) => undefined } satisfies Routes, current: current satisfies Routes };
}
export async function current(options: Omit<Runtime, 'writeSlotSetting'>, base: Pick<Work, 'host' | 'delegation' | 'delegations' | 'holderOf' | 'isHubSession' | 'localName' | 'blockedMessage' | 'reread'>) {
  const work = createMachineWork({ ...base, agentsOf: async () => null, version: '1' });
  const owner: string | null | undefined = await work.ownerOf('ses_1');
  await work.loadTeam();
  createMachinesRuntime({ ...options, extend: (): MachinesExtension => ({ registerRoutes: () => undefined, guard: (_req, _res, next) => next() }) });
  return owner ?? await machineWork.ownerOf?.('ses_1');
}
export async function host(node: NodeRecord, given: NodesHost, chooser: Parameters<typeof createDraftChooser>[0], records: Delegations) {
  const views: NodeView[] = await given.list();
  const [view] = await given.list(true);
  const running: number | null | undefined = view?.running;
  if (view?.activity.kind === 'running') view.activity.count.toFixed();
  const confirmed = await given.confirmDraft(node, AbortSignal.timeout(1));
  const choice = await createDraftChooser({ ...chooser, host: given })('/repo', null, { id: 'local', directory: '/repo' });
  const [record] = records.team();
  if (record) await records.deliveryRestored(record);
  await records.deliveryFailed('a1b2c3d4e5f6', 'ses_1', 'ses_2');
  const icon: string | undefined = node.last?.icon;
  return { views, running, icon, folder: confirmed?.projects[0]?.directory, online: await given.checkReach(node.id), choice, at: record?.deliveryProblemAt };
}
export function pieces(nodes: Omit<NodeDispatcherNodes, 'checkReach'>, sessions: ReturnType<typeof createNodeSessions>, events: NodeEventsHost, req: Parameters<typeof nodeRouteOf>[0]) {
  const dispatcher = createNodeDispatcher({ nodes, sessions: { ...sessions, isConflicting: () => false } });
  const route = nodeRouteOf(req, new URL('http://localhost/api/session'), { ...sessions, isConflicting: () => false });
  const emit = (event: NodeUiEvent) => event.type;
  const same: boolean = atSamePathInRepository('a', 'a');
  return { close: dispatcher.close, node: route?.kind === 'node' ? route.nodeId : null, emit, same, blocked: events.isBlocked() };
}
export const values = {
  createNodeEventSources, composeSocketAdmission, createNodeSockets, createNodesHost, createDelegations, createSatelliteRuntime,
  satelliteStartDirectory, createNodeRegistry, disconnected: disconnectHostGuest(undefined, null),
};
type StatusInput = Omit<NodeStatusDependencies, 'reservations'>;
export async function status(input: StatusInput) {
  const slots = createNodeStatusReader({ ...input, reservations: createSlotReservations() });
  const { total } = await slots.readSlots();
  (await slots.reserveSlot()).release();
  const starts = createNodeStatusReader({ ...input, reservations: createPendingStarts() });
  const { running, load } = await starts.readLoad();
  (await starts.trackStart()).release();
  const defaults = await createNodeStatusReader(input).readSlots();
  return { total, running, load, free: defaults.free };
}
export async function placements({ route }: Pick<MachineWork, 'route'>) {
  const slot = await machineWork.reserveSlot();
  slot.bind('ses_1');
  slot.release();
  const start = await machineWork.trackStart();
  start.release();
  const slots: MachineWork = { route, reserveSlot: async () => slot };
  const starts: MachineWork = { route, trackStart: async () => start };
  return [slots, starts, machineWork, null] satisfies Control['machineWork'][];
}

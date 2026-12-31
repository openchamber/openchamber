import { createNodeStatusReader, type NodeSlots, type LegacySlots, type NodeStatusDependencies } from '@openchamber/web/server/lib/node-self/status.js';
import { createMachineAgentPort } from '@openchamber/web/server/lib/nodes/workflow-agents.js';
import { createPendingStarts } from '@openchamber/web/server/lib/node-self/pending-starts.js';
import { createResourceReader } from '@openchamber/web/server/lib/node-self/resources.js';

declare const old: NodeStatusDependencies;
declare const options: Parameters<typeof createMachineAgentPort>[0];
const slots: NodeSlots = await createNodeStatusReader(old).readSlots();
const { reservations, ...common } = old;
const current = createNodeStatusReader({ ...common, reservations: createPendingStarts(), readResources: createResourceReader(async () => '/') });
const legacy: LegacySlots = (await current.read(true)).slots;
const running: number = (await current.readLoad()).running;
const { host, delegation, drain, autoSources } = options;
const worker = createMachineAgentPort(options);
await worker.candidates({ directory: '/', target: { kind: 'auto' }, model: null });
const coordinator = createMachineAgentPort({ host, delegation, drain, askStatus: autoSources.askStatus });
await coordinator.requireCoordinator('desk');
await coordinator.candidates({ directory: '/', target: { kind: 'node', node: 'desk' }, model: null, squad: true, coordinator: true });
export { slots, legacy, running, reservations };

import { z } from 'zod';
import { binding } from '../../native.js';
import { upstreamKeyOfNode } from '../../node-session-keys.js';
import { nodeKeyOf } from './paths.js';
import type * as API from '../../../contracts/lib/nodes/extension-waits.js';

export const WAITS_UPDATED = 'openchamber:extension-waits.updated';
const name = z.string().min(1);
const wait = z.object({
  sessionID: name, directory: name.nullable(), waitId: name, source: name, extension: name, title: name, label: name.nullable(),
  args: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  startedAt: z.number(), status: z.enum(['waiting', 'waking']), runCount: z.number().optional(), lastRunAt: z.number().optional(),
});
const snapshot = z.object({ revision: z.number(), waits: z.array(wait) });
const event = z.object({ properties: snapshot.extend({ sessionID: name, nodeId: z.never().optional() }) });
type Rows = z.output<typeof wait>[];
type Index = Parameters<typeof API.adaptWaitSnapshot>[1];
const adapt = binding<(rows: Rows, index: Index, key: string, session: string | undefined, directory: typeof nodeKeyOf,
  nodeId: string) => Rows | null>('spaces.machineWaitRows');
export const adaptWaitSnapshot: typeof API.adaptWaitSnapshot = (id, index) => payload => {
  const data = snapshot.safeParse(payload).data;
  return data ? { revision: data.revision, waits: adapt(data.waits, index, upstreamKeyOfNode(id), undefined, nodeKeyOf, id) } : null;
};
export const nodeWaitUpdate: typeof API.nodeWaitUpdate = (nodeId, index, payload) => {
  const data = event.safeParse(payload).data?.properties;
  if (!data) return null;
  const { sessionID, revision } = data;
  const waits = adapt(data.waits, index, upstreamKeyOfNode(nodeId), sessionID, nodeKeyOf, nodeId);
  return waits && { type: 'openchamber:node-extension-waits.updated', properties: { revision, nodeId, sessionID, waits } };
};

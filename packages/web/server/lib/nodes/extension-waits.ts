import { z } from 'zod';

import type { JsonValue } from '../event-stream/contracts.js';
import { nodeKeyOf } from './paths.js';
import { upstreamKeyOfNode, type NodeSessions } from './sessions.js';

export const WAITS_UPDATED = 'openchamber:extension-waits.updated';

const snapshotSchema = z.object({
  revision: z.number(),
  waits: z.array(z.object({
    sessionID: z.string().min(1),
    directory: z.string().min(1).nullable(),
    waitId: z.string().min(1),
    source: z.string().min(1),
    extension: z.string().min(1),
    title: z.string().min(1),
    label: z.string().min(1).nullable(),
    args: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
    startedAt: z.number(),
    status: z.enum(['waiting', 'waking']),
    runCount: z.number().optional(),
    lastRunAt: z.number().optional(),
  })),
});
const updateSchema = z.object({
  properties: snapshotSchema.extend({ sessionID: z.string().min(1), nodeId: z.never().optional() }),
});

type Index = NodeSessions['index'];

const projectWaits = (nodeId: string, index: Index, waits: z.infer<typeof snapshotSchema>['waits']) => {
  const key = upstreamKeyOfNode(nodeId);
  return waits.flatMap((wait) => {
    if (index.sessionDropCode(key, wait.sessionID, wait.directory) !== null) return [];
    return [{ ...wait, directory: wait.directory === null ? null : nodeKeyOf(nodeId, wait.directory) }];
  });
};

export const adaptWaitSnapshot = (nodeId: string, index: Index) => (payload: JsonValue): JsonValue => {
  const parsed = snapshotSchema.safeParse(payload);
  if (!parsed.success) return null;
  const { revision, waits } = parsed.data;
  return { revision, waits: projectWaits(nodeId, index, waits) };
};

export const nodeWaitUpdate = (nodeId: string, index: Index, payload: JsonValue) => {
  const parsed = updateSchema.safeParse(payload);
  if (!parsed.success) return null;
  const { revision, sessionID, waits } = parsed.data.properties;
  if (index.sessionDropCode(upstreamKeyOfNode(nodeId), sessionID) !== null) return null;
  if (waits.some((wait) => wait.sessionID !== sessionID)) return null;
  const projected = projectWaits(nodeId, index, waits);
  if (projected.length !== waits.length) return null;
  return { type: 'openchamber:node-extension-waits.updated', properties: { revision, nodeId, sessionID, waits: projected } };
};

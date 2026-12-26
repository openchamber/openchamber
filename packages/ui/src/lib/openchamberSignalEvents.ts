import { z } from 'zod';

const signalTypes = [
  'source-control-providers-changed',
  'tracker-providers-changed',
  'quota-providers-changed',
  'quota-credentials-changed',
  'guests-changed',
  'guest-marks-changed',
] as const;

export type SignalEvent = { type: (typeof signalTypes)[number] } | { type: 'session-statuses-ready'; nodeId?: string } | { type: 'node-guests-changed' | 'node-guest-marks-changed'; nodeId: string };

const signalEvents = new Map<string, SignalEvent>(signalTypes.map((type) => [`openchamber:${type}`, { type }]));
const ofNode = z.object({ nodeId: z.string().regex(/^[0-9a-f]{12}$/) });

export const signalEventFor = (envelopeType: string, properties: unknown): SignalEvent | undefined => {
  const nodeId = ofNode.safeParse(properties).data?.nodeId;
  if (envelopeType === 'openchamber:session-statuses-ready') return { type: 'session-statuses-ready', nodeId };
  if (envelopeType === 'openchamber:node-guests-changed') return nodeId ? { type: 'node-guests-changed', nodeId } : undefined;
  if (envelopeType === 'openchamber:node-guest-marks-changed') return nodeId ? { type: 'node-guest-marks-changed', nodeId } : undefined;
  return signalEvents.get(envelopeType);
};

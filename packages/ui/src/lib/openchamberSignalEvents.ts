import { z } from 'zod';

const signalTypes = [
  'source-control-providers-changed',
  'tracker-providers-changed',
  'quota-providers-changed',
  'quota-credentials-changed',
  'guests-changed',
  'guest-marks-changed',
] as const;

export type SignalEvent = { type: (typeof signalTypes)[number] } | { type: 'session-statuses-ready'; nodeId?: string };

const signalEvents = new Map<string, SignalEvent>(signalTypes.map((type) => [`openchamber:${type}`, { type }]));
const statusesReady = z.object({ nodeId: z.string().regex(/^[0-9a-f]{12}$/).optional() });

export const signalEventFor = (envelopeType: string, properties: unknown): SignalEvent | undefined => {
  if (envelopeType !== 'openchamber:session-statuses-ready') return signalEvents.get(envelopeType);
  return { type: 'session-statuses-ready', nodeId: statusesReady.safeParse(properties).data?.nodeId };
};

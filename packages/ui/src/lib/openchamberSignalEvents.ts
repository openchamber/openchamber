const signalTypes = [
  'source-control-providers-changed',
  'tracker-providers-changed',
  'quota-providers-changed',
  'quota-credentials-changed',
  'guests-changed',
  'guest-marks-changed',
  'session-statuses-ready',
] as const;

export type SignalEvent = { type: (typeof signalTypes)[number] };

const signalEvents = new Map<string, SignalEvent>(signalTypes.map((type) => [`openchamber:${type}`, { type }]));

export const signalEventFor = (envelopeType: string): SignalEvent | undefined => signalEvents.get(envelopeType);

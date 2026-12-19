export type ControlEnvelope = { type: string; properties: unknown };
type ControlStream = { close: () => void; dispatch: (envelope: ControlEnvelope) => void };

let stream: ControlStream | null = null;
let followsOwner = false;
const observers = new Set<(envelope: ControlEnvelope) => void>();

export const connectOwnerControlStream = (next: ControlStream): void => { stream = next; };

export const followsOwnerControlStream = (): boolean => followsOwner;

export const deliverControlEnvelope = (envelope: ControlEnvelope, dispatch: ControlStream['dispatch']): void => {
  dispatch(envelope);
  for (const observe of observers) observe(envelope);
};

export const observeOpenchamberControlStream = (observe: (envelope: ControlEnvelope) => void): (() => void) => {
  observers.add(observe);
  return () => { observers.delete(observe); };
};

export const followOwnerOpenchamberControlStream = (): void => {
  followsOwner = true;
  stream?.close();
};

export const deliverOwnerOpenchamberControlEvent = (envelope: ControlEnvelope): void => {
  if (followsOwner) stream?.dispatch(envelope);
};

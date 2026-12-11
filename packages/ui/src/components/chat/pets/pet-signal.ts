let busy = false;
const listeners = new Set<() => void>();

export const setPetSessionBusy = (next: boolean): void => {
  if (busy === next) return;
  busy = next;
  for (const listener of listeners) listener();
};

export const getPetSessionBusy = (): boolean => busy;

export const subscribePetSessionBusy = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

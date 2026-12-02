const listeners = new Set<() => void>();

export const subscribeToSettingsSynced = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const notifySettingsSynced = (): void => {
  for (const listener of listeners) listener();
};

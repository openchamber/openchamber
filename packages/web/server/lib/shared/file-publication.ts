type Listener = (hint?: { origin: 'user' }) => void;

const listeners = new Map<string, Set<Listener>>();

export const subscribeFilePublication = (file: string, listener: Listener) => {
  const set = listeners.get(file) ?? new Set<Listener>();
  set.add(listener);
  listeners.set(file, set);
  return () => {
    set.delete(listener);
    if (!set.size) listeners.delete(file);
  };
};

export const publishFileChange = (file: string, user = false) => {
  for (const listener of listeners.get(file) ?? []) listener(user ? { origin: 'user' } : undefined);
};

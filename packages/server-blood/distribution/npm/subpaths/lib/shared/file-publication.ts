type Listener = (hint?: { origin: 'user' }) => void;
const subscriptions = new Map<string, Set<Listener>>();

export function subscribeFilePublication(file: string, listener: Listener) {
  let group = subscriptions.get(file);
  if (!group) subscriptions.set(file, group = new Set());
  group.add(listener);
  return () => {
    group.delete(listener);
    if (!group.size) subscriptions.delete(file);
  };
}

export function publishFileChange(file: string, user = false) {
  subscriptions.get(file)?.forEach(listener => listener(user ? { origin: 'user' } : undefined));
}

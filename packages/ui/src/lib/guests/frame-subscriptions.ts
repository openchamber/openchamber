import { HostRequestError } from '@openchamber/sdk';

export const createGuestFrameSubscriptions = () => {
  const subscriptions = new Map<string, () => void>();
  const unsubscribeFrom = (id: string) => {
    subscriptions.get(id)?.();
    subscriptions.delete(id);
  };
  return {
    holds: subscriptions,
    subscribeTo: (id: string, observe: () => () => void) => {
      unsubscribeFrom(id);
      if (subscriptions.size >= 32) throw new HostRequestError('HOST_REJECTED', 'At most 32 subscriptions per frame.');
      subscriptions.set(id, observe());
    },
    unsubscribeFrom,
    clearSubscriptions: () => {
      for (const unsubscribe of subscriptions.values()) unsubscribe();
      subscriptions.clear();
    },
  };
};

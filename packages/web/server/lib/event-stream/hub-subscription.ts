export interface HubSubscriptionTarget<Payload> {
  subscribeEvent: (listener: (event: { translated?: () => Payload[] } | null | undefined) => void) => () => void;
  subscribeStatus: (listener: (status: { type: string } | null | undefined) => void) => () => void;
  isConnected?: () => boolean;
}

export const createHubSubscription = () => {
  let hubConnected = () => true;
  let unsubscribeCurrent: (() => void) | null = null;

  const attach = <Payload>(
    hub: HubSubscriptionTarget<Payload> | null | undefined,
    { onPayload, onConnect }: { onPayload: (payload: Payload) => void; onConnect: () => void },
  ) => {
    hubConnected = () => hub?.isConnected?.() ?? true;
    unsubscribeCurrent?.();
    const unsubEvent = hub?.subscribeEvent((event) => {
      for (const payload of event?.translated?.() ?? []) onPayload(payload);
    });
    const unsubStatus = hub?.subscribeStatus((status) => {
      if (status?.type === 'connect') onConnect();
    });
    const unsubscribe = () => {
      unsubEvent?.();
      unsubStatus?.();
      if (unsubscribeCurrent === unsubscribe) unsubscribeCurrent = null;
    };
    unsubscribeCurrent = unsubscribe;
    return unsubscribe;
  };

  const stop = () => {
    unsubscribeCurrent?.();
    unsubscribeCurrent = null;
  };

  return { attach, stop, isConnected: () => hubConnected() };
};

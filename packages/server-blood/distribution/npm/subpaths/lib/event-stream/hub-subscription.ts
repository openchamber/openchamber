import type { HubSubscriptionTarget } from '../../../contracts/lib/event-stream/hub-subscription.js';

export function createHubSubscription() {
  let release: (() => void) | undefined;
  let connected = () => true;
  return {
    attach<T>(hub: HubSubscriptionTarget<T> | null | undefined, { onPayload, onConnect }: {
      onPayload(value: T): void; onConnect(): void;
    }) {
      connected = () => hub?.isConnected?.() ?? true;
      release?.();
      const events = hub?.subscribeEvent(event => {
        for (const value of event?.translated?.() ?? []) onPayload(value);
      });
      const status = hub?.subscribeStatus(update => {
        if (update?.type === 'connect') onConnect();
      });
      function detach() {
        events?.();
        status?.();
        if (release === detach) release = undefined;
      }
      release = detach;
      return detach;
    },
    isConnected: () => connected(),
    stop() {
      release?.();
      release = undefined;
    },
  };
}

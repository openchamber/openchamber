import { acceptsToolViewEvent, grantViewedPlan } from '../nodes/tool-view.js';
import type { createNotificationEmitterRuntime as Create } from '../../../contracts/lib/notifications/emitter-runtime.js';
import type { NotificationUiEvent } from './contracts.js';

export const createNotificationEmitterRuntime: typeof Create = ({
  process, desktopNotifyPrefix, getDesktopNotifyEnabled, getOpenChamberEventClients, getBroadcastGlobalUiEvent, onDesktopNotification,
}) => {
  const writeSseEvent: ReturnType<typeof Create>['writeSseEvent'] = (client, payload, encoded) => {
    if (!acceptsToolViewEvent(client, payload)) return false;
    const plan = grantViewedPlan(client, payload);
    const body = plan ? JSON.stringify(plan) : encoded ?? JSON.stringify(payload);
    client.write(`data: ${body}\n\n`);
    return true;
  };
  return {
    writeSseEvent,
    setOnDesktopNotification(handler) { onDesktopNotification = handler; },
    emitDesktopNotification(payload) {
      if (!getDesktopNotifyEnabled() || !payload) return false;
      try {
        if (onDesktopNotification) onDesktopNotification(payload);
        else process.stdout.write(`${desktopNotifyPrefix}${JSON.stringify(payload)}\n`);
        return true;
      } catch { return false; }
    },
    broadcastUiNotification(payload, options = {}) {
      const desktopStdoutActive = getDesktopNotifyEnabled();
      if (!payload) return;
      const event: NotificationUiEvent = {
        type: 'openchamber:notification',
        properties: { ...payload, desktopNotificationDelivered: options.desktopNotificationDelivered === true, desktopStdoutActive },
      };
      const clients = getOpenChamberEventClients?.();
      if (clients?.size) {
        const encoded = JSON.stringify(event);
        for (const client of clients) {
          try { writeSseEvent(client, event, encoded); }
          catch { continue; }
        }
      }
      getBroadcastGlobalUiEvent?.()?.(event);
    },
  };
};

import type { NotificationPayload, NotificationUiEvent, SseWriter } from './contracts.js';
import { acceptsToolViewEvent, grantViewedPlan } from '../nodes/tool-view.js';

type DesktopNotificationHandler = (payload: NotificationPayload) => void;

interface NotificationEmitterDependencies {
  process: { stdout: SseWriter };
  getDesktopNotifyEnabled: () => boolean;
  desktopNotifyPrefix: string;
  getOpenChamberEventClients?: () => Set<SseWriter>;
  getBroadcastGlobalUiEvent?: () => ((event: NotificationUiEvent) => void) | null;
  onDesktopNotification?: DesktopNotificationHandler | null;
}

export const createNotificationEmitterRuntime = (dependencies: NotificationEmitterDependencies) => {
  const {
    process,
    getDesktopNotifyEnabled,
    desktopNotifyPrefix,
    getOpenChamberEventClients = () => new Set(),
    getBroadcastGlobalUiEvent,
    onDesktopNotification: initialOnDesktopNotification,
  } = dependencies;

  let onDesktopNotification = initialOnDesktopNotification ?? null;

  const setOnDesktopNotification = (cb: DesktopNotificationHandler | null) => {
    onDesktopNotification = cb;
  };

  const writeSseEvent = <Payload>(res: SseWriter, payload: Payload, serializedPayload?: string) => {
    if (!acceptsToolViewEvent(res, payload)) return false;
    const plan = grantViewedPlan(res, payload);
    res.write(`data: ${plan ? JSON.stringify(plan) : serializedPayload ?? JSON.stringify(payload)}\n\n`);
    return true;
  };

  const emitDesktopNotification = (payload: NotificationPayload | null | undefined) => {
    const desktopNotifyEnabled = getDesktopNotifyEnabled();
    if (!desktopNotifyEnabled) {
      return false;
    }

    if (!payload) {
      return false;
    }

    if (onDesktopNotification) {
      try {
        onDesktopNotification(payload);
        return true;
      } catch {
        return false;
      }
    }

    try {
      process.stdout.write(`${desktopNotifyPrefix}${JSON.stringify(payload)}\n`);
      return true;
    } catch {
      return false;
    }
  };

  const broadcastUiNotification = (payload: NotificationPayload | null | undefined, options: { desktopNotificationDelivered?: boolean } = {}) => {
    const desktopNotifyEnabled = getDesktopNotifyEnabled();
    if (!payload) {
      return;
    }

    const desktopNotificationDelivered = options.desktopNotificationDelivered === true;

    const syntheticPayload: NotificationUiEvent = {
      type: 'openchamber:notification',
      properties: {
        ...payload,
        desktopNotificationDelivered,
        desktopStdoutActive: desktopNotifyEnabled,
      },
    };

    const controlClients = getOpenChamberEventClients();
    if (controlClients.size > 0) {
      const serializedPayload = JSON.stringify(syntheticPayload);
      for (const client of controlClients) {
        try {
          writeSseEvent(client, syntheticPayload, serializedPayload);
        } catch {
          continue;
        }
      }
    }

    getBroadcastGlobalUiEvent?.()?.(syntheticPayload);
  };

  return {
    writeSseEvent,
    emitDesktopNotification,
    broadcastUiNotification,
    setOnDesktopNotification,
  };
};

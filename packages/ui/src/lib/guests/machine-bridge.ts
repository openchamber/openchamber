import { HostRequestError, OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL, type GuestMessage, type HostMessage } from '@openchamber/sdk';

import type { createGuestFrameSubscriptions } from './frame-subscriptions.ts';
import { errorResult, okResult } from './host-bridge.ts';
import { machineGuestService, machineGuestServiceStatus, machineGuestStorage } from './machine-client.ts';
import { machineSessionOf, observeMachineWorkspace, readMachineWorkspace } from './machine-workspace.ts';
import { openGuestSessionFromFrame } from './workspace.ts';

type MachineFrame = {
  nodeId: string;
  guestId: string;
  maySeeSessions: () => boolean;
  clicked: () => boolean;
  isOpen: () => boolean;
  showChat?: () => void;
  subscriptions: ReturnType<typeof createGuestFrameSubscriptions>;
  post: (message: HostMessage) => void;
};

export const answerMachineGuest = async (message: GuestMessage, frame: MachineFrame): Promise<HostMessage | null> => {
  const { nodeId, guestId, subscriptions } = frame;
  const requireSessions = () => {
    if (!frame.maySeeSessions()) throw new HostRequestError('NOT_GRANTED', 'The machine has not allowed this capability for the extension.');
  };
  if (!('id' in message)) return null;
  try {
    switch (message.type) {
      case 'workspace-read':
        requireSessions();
        return okResult(message.id, readMachineWorkspace(nodeId, guestId, message.payload));
      case 'workspace-subscribe': {
        requireSessions();
        const { subscriptionId, query } = message.payload;
        subscriptions.subscribeTo(subscriptionId, () => observeMachineWorkspace(nodeId, guestId, query, (snapshot) => {
          if (frame.isOpen() && frame.maySeeSessions()) {
            frame.post({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'workspace', payload: { subscriptionId, snapshot } });
          }
        }));
        return okResult(message.id);
      }
      case 'workspace-unsubscribe':
        subscriptions.unsubscribeFrom(message.payload.subscriptionId);
        return okResult(message.id);
      case 'open-session':
        requireSessions();
        if (!frame.clicked()) return errorResult(message.id, 'A page opens a session only after a click.');
        if (!machineSessionOf(nodeId, message.payload.sessionId)) return errorResult(message.id, 'Session is not available.', 'NO_SESSION');
        await openGuestSessionFromFrame(message.payload.sessionId, message.payload.messageId, frame.showChat);
        return okResult(message.id);
      case 'service-request':
      case 'service-status': {
        const answer = message.type === 'service-status'
          ? await machineGuestServiceStatus(nodeId, guestId)
          : await machineGuestService(nodeId, guestId, message.payload);
        return answer.ok ? okResult(message.id, answer.result) : errorResult(message.id, answer.message, answer.code);
      }
      case 'storage': {
        if (message.payload.scope === 'device') break;
        const answer = await machineGuestStorage(nodeId, guestId, message.payload);
        return answer.ok ? okResult(message.id, answer.result) : errorResult(message.id, answer.message, answer.code);
      }
      default:
        break;
    }
    return errorResult(message.id, 'An extension of another machine cannot do this here yet.', 'UNSUPPORTED');
  } catch (error) {
    return error instanceof HostRequestError
      ? errorResult(message.id, error.message, error.code)
      : errorResult(message.id, 'Extension operation failed.');
  }
};

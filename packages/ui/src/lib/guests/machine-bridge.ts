import { HostRequestError, OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL, type GuestMessage, type GuestStatusControl, type HostMessage, type ToastRequest } from '@openchamber/sdk';

import type { copyTextToClipboard } from '@/lib/clipboard';
import { formatMessage, useI18nStore } from '@/lib/i18n';

import type { createGuestFrameSubscriptions } from './frame-subscriptions.ts';
import { errorResult, isLinkableUrl, okResult } from './host-bridge.ts';
import { machineGuestService, machineGuestServiceStatus, machineGuestStorage } from './machine-client.ts';
import { machineGuestLabel } from './machine-store.ts';
import { machineSessionOf, observeMachineWorkspace, readMachineWorkspace } from './machine-workspace.ts';
import { openMachineUrl } from './open-url.ts';
import { showGuestToast } from './toast.tsx';
import { openGuestSessionFromFrame } from './workspace.ts';

type MachineFrame = {
  nodeId: string;
  guestId: string;
  isActive: () => boolean;
  maySeeSessions: () => boolean;
  clicked: boolean;
  copy: typeof copyTextToClipboard;
  directory: () => string | null;
  chatRequest?: (message: Extract<GuestMessage, { type: 'compose' | 'attach' | 'generate' | 'start-session' }>) => Promise<HostMessage>;
  isOpen: () => boolean;
  showChat?: () => void;
  answerBlock?: (text: string) => Promise<void>;
  popoverBlock?: string | null;
  closePopoverBlock?: (reason: 'closed' | 'escape') => void;
  resize?: (height: number) => void;
  setStatusControls?: (controls: GuestStatusControl[]) => void;
  setStatusSummary?: (summary: string | null, scope: number) => void;
  subscriptions: ReturnType<typeof createGuestFrameSubscriptions>;
  post: (message: HostMessage) => void;
};

const LINK_PAUSE_MS = 1_000;
let linkOpenedAt = -Infinity;

const showMachineToast = (request: ToastRequest, { nodeId, guestId }: MachineFrame): void => (
  showGuestToast(request, `node:${nodeId}`, { name: machineGuestLabel(nodeId, guestId) })
);

export const answerMachineGuest = async (message: GuestMessage, frame: MachineFrame): Promise<HostMessage | null> => {
  const { nodeId, guestId, subscriptions, answerBlock, resize } = frame;
  const requireSessions = () => {
    if (!frame.maySeeSessions()) throw new HostRequestError('NOT_GRANTED', 'The machine has not allowed this capability for the extension.');
  };
  if (!('id' in message)) return null;
  try {
    switch (message.type) {
      case 'compose':
      case 'attach':
      case 'generate':
      case 'start-session':
        if (!frame.chatRequest) break;
        if ((message.type === 'attach' || message.type === 'start-session') && !isLinkableUrl(message.payload.url)) {
          return errorResult(message.id, 'The item needs an http(s) or app link.');
        }
        return await frame.chatRequest(message);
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
        if (!frame.clicked) return errorResult(message.id, 'A page opens a session only after a click.');
        if (!machineSessionOf(nodeId, message.payload.sessionId)) return errorResult(message.id, 'Session is not available.', 'NO_SESSION');
        await openGuestSessionFromFrame(message.payload.sessionId, message.payload.messageId, frame.showChat);
        return okResult(message.id);
      case 'toast':
        showMachineToast(message.payload, frame);
        return okResult(message.id);
      case 'open-url': {
        if (!frame.clicked) return errorResult(message.id, 'A page opens a link only after a click.');
        const { url } = message.payload;
        if (Date.now() - linkOpenedAt < LINK_PAUSE_MS) return errorResult(message.id, 'A page opens one link at a time.');
        linkOpenedAt = Date.now();
        if (await openMachineUrl(url, frame.directory())) return okResult(message.id);
        showMachineToast({ kind: 'error', message: formatMessage(useI18nStore.getState().dictionary, 'contextPanel.plugin.machineLinkRefused'), copy: { text: url } }, frame);
        return errorResult(message.id, 'Could not open URL.');
      }
      case 'clipboard-write': {
        if (!frame.clicked) return errorResult(message.id, 'A page copies only after a click.');
        const copied = await frame.copy(message.payload.text);
        return copied.ok ? okResult(message.id) : errorResult(message.id, 'Could not write clipboard.');
      }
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
      case 'block-answer':
        if (frame.popoverBlock) return errorResult(message.id, 'A block opened in a popover cannot answer the agent.');
        if (!answerBlock) break;
        if (!frame.clicked) return errorResult(message.id, 'answerBlock works only from a click.');
        if (!frame.isActive()) return errorResult(message.id, 'The machine has not said that this extension is on.', 'HOST_UNAVAILABLE');
        return await answerBlock(message.payload.text).then(
          () => okResult(message.id),
          (error: Error) => errorResult(message.id, error.message),
        );
      case 'popover-close':
        if (!frame.popoverBlock || !frame.closePopoverBlock) break;
        if (message.payload.id !== frame.popoverBlock) return errorResult(message.id, 'A block in a popover may close only itself.');
        frame.closePopoverBlock(message.payload.reason ?? 'closed');
        return okResult(message.id);
      case 'resize':
        if (!resize) break;
        resize(message.payload.height);
        return okResult(message.id);
      case 'status-controls':
        if (!frame.setStatusControls) break;
        frame.setStatusControls(message.payload.controls);
        return okResult(message.id);
      case 'status-summary':
        if (!frame.setStatusSummary) break;
        frame.setStatusSummary(message.payload.summary, message.payload.scope);
        return okResult(message.id);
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

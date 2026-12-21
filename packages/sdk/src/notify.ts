import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';
import type { GuestCall, HostRequestErrorCode, HostResultPayload } from './contract.ts';

export const GUEST_NOTIFY_TITLE_MAX = 120;
export const GUEST_NOTIFY_BODY_MAX = 500;
export const GUEST_NOTIFY_TAG_MAX = 128;

export type GuestNotifyRequest = {
  title: string;
  body?: string | undefined;
  tag?: string | undefined;
  showWhenFocused?: boolean | undefined;
};

export type GuestNotifyDisabledReason = 'extension-disabled';

export type GuestNotifyResult =
  | { delivered: true }
  | { delivered: false; reason: GuestNotifyDisabledReason };

export type GuestNotifyMessage = GuestCall<'notify', GuestNotifyRequest>;
export type GuestNotifyFeatures = { notify?: true };

export type GuestNotifyClient = {
  notify: (request: GuestNotifyRequest) => Promise<GuestNotifyResult>;
};

export const isGuestNotifyResult = (
  value: HostResultPayload | undefined,
): value is GuestNotifyResult => Boolean(
  value
  && 'delivered' in value
  && (value.delivered === true || (value.delivered === false && 'reason' in value && value.reason === 'extension-disabled')),
);

export const guestNotifyCalls = (
  send: (message: GuestNotifyMessage) => Promise<HostResultPayload | undefined>,
  nextId: () => string,
  refuse: (code: HostRequestErrorCode, message: string) => Promise<never>,
  hostSupportsNotify: () => boolean,
): GuestNotifyClient => ({
  notify: async (payload) => {
    if (!hostSupportsNotify()) {
      return refuse('UNSUPPORTED', 'This host does not support extension notifications.');
    }
    const title = payload.title.trim();
    if (!title || title.length > GUEST_NOTIFY_TITLE_MAX) {
      return refuse('HOST_REJECTED', `Notification title must contain 1 to ${GUEST_NOTIFY_TITLE_MAX} characters.`);
    }
    const next: GuestNotifyRequest = { title };
    if (payload.body !== undefined) {
      const body = payload.body.trim();
      if (!body || body.length > GUEST_NOTIFY_BODY_MAX) {
        return refuse('HOST_REJECTED', `Notification body must contain 1 to ${GUEST_NOTIFY_BODY_MAX} characters.`);
      }
      next.body = body;
    }
    if (payload.tag !== undefined) {
      const tag = payload.tag.trim();
      if (!tag || tag.length > GUEST_NOTIFY_TAG_MAX) {
        return refuse('HOST_REJECTED', `Notification tag must contain 1 to ${GUEST_NOTIFY_TAG_MAX} characters.`);
      }
      next.tag = tag;
    }
    if (payload.showWhenFocused !== undefined) {
      next.showWhenFocused = payload.showWhenFocused;
    }
    const result = await send({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: 'notify',
      id: nextId(),
      payload: next,
    });
    if (!isGuestNotifyResult(result)) {
      return refuse('HOST_REJECTED', 'Host did not return a notification result.');
    }
    return result;
  },
});

import {
  GUEST_NOTIFY_TITLE_MAX,
  isGuestApproved,
  requestedGuestCapabilities,
  type GuestNotifyRequest,
  type GuestNotifyResult,
  type HostRequestErrorCode,
} from '@openchamber/sdk';

import { createPluginNotificationEmitter } from './emit-route.js';
import type { GuestRecord } from '../guests/contracts.js';
import type { NotificationPayload } from './contracts.js';
import { hasErrorMessage } from './inputs.js';
import { resolvePluginPushTag, type PluginNotice } from './plugin-push.js';
import { extensionWebRoute } from './push-fanout.js';

export const GUEST_NOTIFY_WINDOW_MS = 60_000;
export const GUEST_NOTIFY_RATE_PER_MINUTE = 5;
export const GUEST_NOTIFY_POOL_PER_MINUTE = 20;

export type GuestNotifySendResult =
  | { ok: true; result: GuestNotifyResult }
  | {
    ok: false;
    status: 400 | 401 | 403 | 404 | 429;
    code: HostRequestErrorCode | 'HANDLE_UNKNOWN' | 'BAD_REQUEST' | 'NOT_FOUND';
    message: string;
    retryAfter?: number;
  };

export interface GuestNotificationDependencies {
  listGuests: () => Promise<GuestRecord[]>;
  readSettingsFromDiskMigrated: () => Promise<{ nativeNotificationsEnabled?: boolean; notificationMode?: string }>;
  emitDesktopNotification: (payload: NotificationPayload) => boolean;
  broadcastUiNotification: (payload: NotificationPayload, options: { desktopNotificationDelivered: boolean }) => void;
  pushPluginNotification: (notice: PluginNotice) => Promise<void>;
  now?: () => number;
}

const clampTitle = (value: string): string => (
  value.length <= GUEST_NOTIFY_TITLE_MAX
    ? value
    : `${value.slice(0, GUEST_NOTIFY_TITLE_MAX - 1).trimEnd()}…`
);

export const formatGuestNotificationTitle = (guestName: string, title: string): string => {
  const cleanName = guestName.trim();
  const cleanTitle = title.trim();
  if (!cleanName) return clampTitle(cleanTitle);
  const prefixed = cleanTitle.toLowerCase().startsWith(`${cleanName.toLowerCase()}:`)
    ? cleanTitle
    : `${cleanName}: ${cleanTitle}`;
  return clampTitle(prefixed);
};

export const guestNotificationTag = (guestId: string, tag?: string): string => resolvePluginPushTag(tag, guestId);

const authorizeGuest = (guest: GuestRecord | undefined): Extract<GuestNotifySendResult, { ok: false }> | GuestRecord => {
  if (!guest) return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Extension not found.' };
  if (guest.enabled === false) {
    return { ok: false, status: 403, code: 'DISABLED', message: `${guest.name} is disabled in Settings → Extensions.` };
  }
  const requested = requestedGuestCapabilities(guest);
  const granted = guest.capabilityGrants ?? [];
  if (!isGuestApproved({ requested, granted })) {
    return { ok: false, status: 403, code: 'DISABLED', message: `${guest.name} is waiting for approval in Settings → Extensions.` };
  }
  if (!requested.includes('notify') || !granted.includes('notify')) {
    return {
      ok: false,
      status: 403,
      code: 'NOT_GRANTED',
      message: `${guest.name} has not been allowed to send notifications. Review it in Settings → Extensions.`,
    };
  }
  return guest;
};

export const createGuestNotificationEmitter = ({
  listGuests,
  readSettingsFromDiskMigrated,
  emitDesktopNotification,
  broadcastUiNotification,
  pushPluginNotification,
  now = Date.now,
}: GuestNotificationDependencies) => {
  const guestWindows = new Map<string, number[]>();
  let poolWindow: number[] = [];

  const checkAndRecordRate = (guestId: string): number => {
    const current = now();
    const recentGuest = (guestWindows.get(guestId) ?? []).filter((at) => current - at < GUEST_NOTIFY_WINDOW_MS);
    poolWindow = poolWindow.filter((at) => current - at < GUEST_NOTIFY_WINDOW_MS);
    if (recentGuest.length >= GUEST_NOTIFY_RATE_PER_MINUTE) {
      guestWindows.set(guestId, recentGuest);
      const oldest = recentGuest[0] ?? current;
      return Math.max(1, Math.ceil((oldest + GUEST_NOTIFY_WINDOW_MS - current) / 1000));
    }
    if (poolWindow.length >= GUEST_NOTIFY_POOL_PER_MINUTE) {
      guestWindows.set(guestId, recentGuest);
      const oldest = poolWindow[0] ?? current;
      return Math.max(1, Math.ceil((oldest + GUEST_NOTIFY_WINDOW_MS - current) / 1000));
    }
    recentGuest.push(current);
    guestWindows.set(guestId, recentGuest);
    poolWindow.push(current);
    return 0;
  };

  const loadAuthorized = async (guestId: string): Promise<Extract<GuestNotifySendResult, { ok: false }> | GuestRecord> => {
    const guests = await listGuests();
    return authorizeGuest(guests.find((entry) => entry.id === guestId));
  };

  const send = async (
    guestId: string,
    input: GuestNotifyRequest,
    options?: { verifyActive?: () => boolean },
  ): Promise<GuestNotifySendResult> => {
    const cleanTitle = input.title.trim();
    if (!cleanTitle || cleanTitle.length > GUEST_NOTIFY_TITLE_MAX) {
      return {
        ok: false,
        status: 400,
        code: 'BAD_REQUEST',
        message: 'Invalid notification.',
      };
    }

    if (options?.verifyActive && !options.verifyActive()) {
      return { ok: false, status: 401, code: 'HANDLE_UNKNOWN', message: 'This service is no longer running.' };
    }

    const firstCheck = await loadAuthorized(guestId);
    if ('ok' in firstCheck) return firstCheck;
    if (firstCheck.notifyEnabled !== true) {
      return { ok: true, result: { delivered: false, reason: 'extension-disabled' } };
    }

    const settings = await readSettingsFromDiskMigrated();

    const verified = await loadAuthorized(guestId);
    if (options?.verifyActive && !options.verifyActive()) {
      return { ok: false, status: 401, code: 'HANDLE_UNKNOWN', message: 'This service is no longer running.' };
    }
    if ('ok' in verified) return verified;
    if (verified.notifyEnabled !== true) {
      return { ok: true, result: { delivered: false, reason: 'extension-disabled' } };
    }

    const retryAfter = checkAndRecordRate(verified.id);
    if (retryAfter > 0) {
      return {
        ok: false,
        status: 429,
        code: 'TOO_MANY_NOTIFICATIONS',
        message: `${verified.name} sends at most ${GUEST_NOTIFY_RATE_PER_MINUTE} notifications a minute.`,
        retryAfter,
      };
    }

    const title = formatGuestNotificationTitle(verified.name, cleanTitle);
    const body = input.body?.trim() || undefined;
    const tag = input.tag?.trim() || undefined;
    const resolvedTag = guestNotificationTag(verified.id, tag);
    const payload: NotificationPayload = {
      title,
      body,
      tag: resolvedTag,
      kind: 'plugin',
      guestId: verified.id,
      requireHidden: true,
      showWhenFocused: input.showWhenFocused === true || settings.notificationMode === 'always',
    };

    pushPluginNotification({
      title,
      body,
      pushTag: resolvedTag,
      webUrl: extensionWebRoute(verified.id),
    }).catch((error) => {
      console.warn('[Notification] extension push failed:', hasErrorMessage(error) ? error.message : error);
    });

    if (settings.nativeNotificationsEnabled !== false) {
      const desktopNotificationDelivered = emitDesktopNotification(payload) === true;
      broadcastUiNotification(payload, { desktopNotificationDelivered });
    }

    return { ok: true, result: { delivered: true } };
  };

  return { send };
};

export type GuestNotificationEmitter = ReturnType<typeof createGuestNotificationEmitter>;

export const createNotificationEmitters = (dependencies: GuestNotificationDependencies) => ({
  pluginNotificationEmitter: createPluginNotificationEmitter(dependencies),
  guestNotificationEmitter: createGuestNotificationEmitter(dependencies),
});

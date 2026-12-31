import { GUEST_NOTIFY_TITLE_MAX, isGuestApproved, requestedGuestCapabilities } from '@openchamber/sdk';
import { binding } from '../../native.js';
import { extensionWebRoute } from '../../extension-route.js';
import { createPluginNotificationEmitter } from './emit-route.js';
import { hasErrorMessage } from './inputs.js';
import { resolvePluginPushTag } from './plugin-push.js';
import type * as Notify from '../../../contracts/lib/notifications/guest-notify.js';
import type { NotificationPayload } from '../../../contracts/lib/notifications/contracts.js';

export const GUEST_NOTIFY_WINDOW_MS = 60000;
export const GUEST_NOTIFY_RATE_PER_MINUTE = 5;
export const GUEST_NOTIFY_POOL_PER_MINUTE = 20;
type Guest = Awaited<ReturnType<Notify.GuestNotificationDependencies['listGuests']>>[number];
type Rate = { guests: Map<string, number[]>; pool: number[] };
type Status = 'missing' | 'disabled' | 'waiting' | 'denied' | 'muted' | 'allowed';
const slot = binding<(state: Rate, id: string, time: number) => number>('account.guestSlot');
const status = binding<(guest: Guest | undefined, requested: typeof requestedGuestCapabilities,
  approved: typeof isGuestApproved) => Status>('account.guestStatus');
const titleOf = binding<(name: string, title: string, max: number) => string>('account.guestTitle');
export const formatGuestNotificationTitle: typeof Notify.formatGuestNotificationTitle = (name, title) =>
  titleOf(name, title, GUEST_NOTIFY_TITLE_MAX);
export const guestNotificationTag: typeof Notify.guestNotificationTag = (id, tag) => resolvePluginPushTag(tag, id);

function check(guest: Guest | undefined): Notify.GuestNotifySendResult | Guest {
  const result = status(guest, requestedGuestCapabilities, isGuestApproved);
  if (!guest || result === 'missing') return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Extension not found.' };
  if (result === 'allowed') return guest;
  if (result === 'muted') return { ok: true, result: { delivered: false, reason: 'extension-disabled' } };
  if (result === 'denied') return { ok: false, status: 403, code: 'NOT_GRANTED',
    message: `${guest.name} has not been allowed to send notifications. Review it in Settings → Extensions.` };
  const reason = result === 'disabled' ? 'disabled' : 'waiting for approval';
  return { ok: false, status: 403, code: 'DISABLED', message: `${guest.name} is ${reason} in Settings → Extensions.` };
}
export const createGuestNotificationEmitter: typeof Notify.createGuestNotificationEmitter = ({
  listGuests, now = Date.now, emitDesktopNotification, readSettingsFromDiskMigrated, broadcastUiNotification, pushPluginNotification,
}) => {
  const rate: Rate = { guests: new Map(), pool: [] };
  const load = async (id: string) => check((await listGuests()).find(entry => entry.id === id));
  const stopped = (): Notify.GuestNotifySendResult =>
    ({ ok: false, status: 401, code: 'HANDLE_UNKNOWN', message: 'This service is no longer running.' });
  return {
    async send(id, input, options) {
      const text = input.title.trim();
      if (!text || text.length > GUEST_NOTIFY_TITLE_MAX) return { ok: false, status: 400, code: 'BAD_REQUEST', message: 'Invalid notification.' };
      if (options?.verifyActive && !options.verifyActive()) return stopped();
      const initial = await load(id);
      if ('ok' in initial) return initial;
      const settings = await readSettingsFromDiskMigrated();
      const guest = await load(id);
      if (options?.verifyActive && !options.verifyActive()) return stopped();
      if ('ok' in guest) return guest;
      const retryAfter = slot(rate, guest.id, now());
      if (retryAfter) return { ok: false, status: 429, code: 'TOO_MANY_NOTIFICATIONS', retryAfter,
        message: `${guest.name} sends at most ${GUEST_NOTIFY_RATE_PER_MINUTE} notifications a minute.` };
      const title = formatGuestNotificationTitle(guest.name, text);
      const body = input.body?.trim() || undefined;
      const tag = guestNotificationTag(guest.id, input.tag?.trim() || undefined);
      const payload: NotificationPayload = {
        title, body, tag, kind: 'plugin', guestId: guest.id, requireHidden: true,
        showWhenFocused: input.showWhenFocused === true || settings.notificationMode === 'always',
      };
      pushPluginNotification({ title, body, pushTag: tag, webUrl: extensionWebRoute(guest.id) }).catch(error => {
        console.warn('[Notification] extension push failed:', hasErrorMessage(error) ? error.message : error);
      });
      if (settings.nativeNotificationsEnabled !== false) {
        broadcastUiNotification(payload, { desktopNotificationDelivered: emitDesktopNotification(payload) === true });
      }
      return { ok: true, result: { delivered: true } };
    },
  };
};
export const createNotificationEmitters: typeof Notify.createNotificationEmitters = dependencies => ({
  pluginNotificationEmitter: createPluginNotificationEmitter(dependencies),
  guestNotificationEmitter: createGuestNotificationEmitter(dependencies),
});

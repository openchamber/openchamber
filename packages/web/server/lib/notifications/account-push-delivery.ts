import crypto from 'node:crypto';
import { z } from 'zod';
import { sealPushContentV2 } from './push-seal.js';
import type { PushContent } from './push-seal.js';
import type { JsonValue } from './contracts.js';
import type { AccountPush, AccountPushTargets } from '../openchamber-account/push.js';
import type { AccountPushDevice, AccountPushNotification } from '../openchamber-account/api-client.js';

type AccountPushClearRequest = Parameters<AccountPush['clear']>[0];

const accountDeviceIdsSchema = z.array(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)).max(8);

export const parseAccountDeviceIds = (value: JsonValue | undefined): string[] => {
  const parsed = accountDeviceIdsSchema.safeParse(value);
  return parsed.success ? [...new Set(parsed.data)] : [];
};

const MAX_TAG_LENGTH = 30;
const ACCOUNT_TAG_PATTERN = /^[A-Za-z0-9._:-]+$/;
const MAX_NOTIFICATIONS_PER_SEND = 50;
const MAX_SEALED_LENGTH = 3 * 1024;
const MAX_CLEAR_DEVICES = 50;
const MAX_CLEAR_TAGS = 20;

export const accountPushTag = (value: string) => {
  if (value.length <= MAX_TAG_LENGTH && ACCOUNT_TAG_PATTERN.test(value)) return value;
  return `h:${crypto.createHash('sha256').update(value, 'utf8').digest('base64url').slice(0, MAX_TAG_LENGTH - 2)}`;
};

const chunks = <T>(items: T[], size: number) => {
  const result: T[][] = [];
  for (let offset = 0; offset < items.length; offset += size) result.push(items.slice(offset, offset + size));
  return result;
};

const sealFor = (instanceId: string, device: AccountPushDevice, content: PushContent) => {
  try {
    return sealPushContentV2({ content, recipientPublicJwk: device.sealPublicJwk, instanceId, deviceId: device.deviceId });
  } catch {
    console.warn('[Account push] a device key could not be used, not sent');
    return null;
  }
};

export const createAccountPushDelivery = (accountPush: AccountPush | undefined) => {
  const targets = async (): Promise<AccountPushTargets | null> => {
    if (!accountPush) return null;
    const found = await accountPush.targets().catch(() => null);
    return found && found.devices.length > 0 ? found : null;
  };

  const send = async (found: AccountPushTargets, content: PushContent, push: { tag?: string | undefined; badge?: number | undefined }): Promise<Set<string>> => {
    const delivered = new Set<string>();
    if (!accountPush) return delivered;
    const collapseId = push.tag ? accountPushTag(push.tag) : undefined;
    const badge = Number.isFinite(push.badge) && push.badge !== undefined && push.badge >= 0 ? Math.trunc(push.badge) : undefined;
    const notifications: AccountPushNotification[] = [];
    for (const device of found.devices) {
      const sealed = sealFor(found.instanceId, device, content);
      if (!sealed) continue;
      if (sealed.length > MAX_SEALED_LENGTH) {
        console.warn('[Account push] sealed notification over the size limit, not sent');
        continue;
      }
      const notification: AccountPushNotification = { deviceId: device.deviceId, sealed };
      if (collapseId) notification.collapseId = collapseId;
      if (badge !== undefined) notification.badge = badge;
      notifications.push(notification);
    }
    for (const batch of chunks(notifications, MAX_NOTIFICATIONS_PER_SEND)) {
      const results = await accountPush.send(batch).catch(() => null);
      if (!results) console.warn('[Account push] send failed');
      for (const result of results?.results ?? []) if (result.ok) delivered.add(result.deviceId);
    }
    return delivered;
  };

  const clear = async (found: AccountPushTargets, entries: string[], badge: number | undefined) => {
    if (!accountPush) return;
    const tags = [...new Set(entries.map((entry) => accountPushTag(entry.split('@')[0] ?? entry)))];
    const deviceIds = found.devices.map((device) => device.deviceId);
    const clearBadge = Number.isFinite(badge) && badge !== undefined && badge >= 0 ? Math.trunc(badge) : undefined;
    for (const tagBatch of chunks(tags, MAX_CLEAR_TAGS)) {
      for (const deviceBatch of chunks(deviceIds, MAX_CLEAR_DEVICES)) {
        const request: AccountPushClearRequest = { deviceIds: deviceBatch, tags: tagBatch };
        if (clearBadge !== undefined) request.badge = clearBadge;
        const results = await accountPush.clear(request).catch(() => null);
        if (!results) console.warn('[Account push] clear failed');
      }
    }
  };

  return { targets, send, clear };
};

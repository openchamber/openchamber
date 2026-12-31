import { createHash } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { sealPushContentV2 } from './push-seal.js';
import type { PushContent } from '../../../contracts/lib/notifications/push-seal.js';
import type { AccountPush, AccountPushTargets } from '../../../contracts/lib/openchamber-account/push.js';
import type { AccountPushDevice, AccountPushNotification } from '../../../contracts/lib/openchamber-account/api-client.js';
import type * as Delivery from '../../../contracts/lib/notifications/account-push-delivery.js';

const ids = z.array(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)).max(8);
export const parseAccountDeviceIds: typeof Delivery.parseAccountDeviceIds = value =>
  [...new Set(ids.safeParse(value).data)];
export const accountPushTag = (tag: string) => /^[A-Za-z0-9._:-]{1,30}$/.test(tag)
  ? tag : `h:${createHash('sha256').update(tag).digest('base64url').slice(0, 28)}`;

function seal(instanceId: string, device: AccountPushDevice, content: PushContent) {
  try {
    return sealPushContentV2({ content, instanceId, deviceId: device.deviceId, recipientPublicJwk: device.sealPublicJwk });
  } catch {
    console.warn('[Account push] a device key could not be used, not sent');
    return null;
  }
}
const sends = binding<(targets: AccountPushTargets, content: PushContent, tag: string | undefined, badge: number | undefined,
  encrypt: typeof seal) => AccountPushNotification[][]>('account.sendBatches');
const clears = binding<(tags: string[], devices: string[], badge?: number) => Parameters<AccountPush['clear']>[0][]>('account.clearBatches');

export const createAccountPushDelivery: typeof Delivery.createAccountPushDelivery = api => ({
  async targets() {
    const targets = await api?.targets().catch(() => null);
    return targets?.devices.length ? targets : null;
  },
  async send(found, content, push) {
    const delivered = new Set<string>();
    if (!api) return delivered;
    const tag = push.tag ? accountPushTag(push.tag) : undefined;
    for (const batch of sends(found, content, tag, push.badge, seal)) {
      const response = await api.send(batch).catch(() => null);
      if (!response) console.warn('[Account push] send failed');
      for (const item of response?.results ?? []) if (item.ok) delivered.add(item.deviceId);
    }
    return delivered;
  },
  async clear(found, entries, badge) {
    if (!api) return;
    const tags = new Set(entries.map(key => accountPushTag(key.split('@', 1)[0] ?? key)));
    for (const batch of clears([...tags], found.devices.map(device => device.deviceId), badge)) {
      if (!await api.clear(batch).catch(() => null)) console.warn('[Account push] clear failed');
    }
  },
});

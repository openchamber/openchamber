import { z } from 'zod';
import { binding } from '../../native.js';
import { deviceStore, selectDevices } from '../../push-devices.js';
import { sessionKeyFor } from './session-key.js';
import { beforePushDeadline } from './push-deadline.js';
import { isString } from './inputs.js';
import type { JsonValue } from '../../../contracts/lib/notifications/contracts.js';
import type { createPushRuntime as Create } from '../../../contracts/lib/notifications/push-runtime.js';

type Clients = Map<string, Map<string, { updatedAt: number; visible: boolean; desktopActive: boolean; platform?: string }>>;
const update = binding<(clients: Clients, ...values: Parameters<ReturnType<typeof Create>['updateUiVisibility']>) => void>('account.browserUpdate');
const visible = binding<(clients: Clients, token?: string, interactive?: boolean, desktop?: boolean) => boolean>('account.browserVisible');
const keys = z.object({ publicKey: z.string(), privateKey: z.string() });
const subscription = z.object({ endpoint: z.string(), p256dh: z.string(), auth: z.string(),
  createdAt: z.number().nullable().catch(null), platform: z.string().optional().catch(undefined) });
const failure = z.object({ statusCode: z.number() });
const fallback = 'mailto:openchamber@localhost';
function normalize(rows?: JsonValue) {
  return Array.isArray(rows) ? rows.flatMap(row => subscription.safeParse(row).data ?? []) : [];
}
export const createPushRuntime: typeof Create = deps => {
  const { loadWebPush, readSettingsFromDiskMigrated: settings, updateSettingsFromDisk: save, getInvalidSessionKeys = async () => new Set<string>() } = deps;
  const store = deviceStore(deps, deps.PUSH_SUBSCRIPTIONS_FILE_PATH, 'endpoint', normalize);
  const clients: Clients = new Map();
  let initialized = false;
  async function getOrCreateVapidKeys() {
    const stored = keys.safeParse((await settings())?.vapidKeys).data;
    if (stored) return stored;
    const { publicKey, privateKey } = (await loadWebPush()).generateVAPIDKeys();
    const next = await save(current => keys.safeParse(current.vapidKeys).success ? current : { ...current, vapidKeys: { publicKey, privateKey } });
    return keys.parse(next.vapidKeys);
  }
  async function subject() {
    const configured = process.env.OPENCHAMBER_VAPID_SUBJECT?.trim();
    if (configured) return configured;
    let origin = process.env.OPENCHAMBER_PUBLIC_ORIGIN?.trim();
    if (!origin) {
      try {
        const value = (await settings())?.publicOrigin;
        if (isString(value)) origin = value.trim();
      } catch { return fallback; }
    }
    return !origin || /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])/.test(origin) ? fallback : origin;
  }
  async function ensurePushInitialized() {
    if (initialized) return;
    const pair = await getOrCreateVapidKeys();
    const contact = await subject();
    if (contact === fallback) console.warn('[Push] No public origin configured for VAPID; set OPENCHAMBER_VAPID_SUBJECT or enable push once from a real origin.');
    (await loadWebPush()).setVapidDetails(contact, pair.publicKey, pair.privateKey);
    initialized = true;
  }
  return {
    getOrCreateVapidKeys,
    async addOrUpdatePushSubscription(token, { endpoint, p256dh, auth }, userAgent, platform) {
      if (!token) return;
      const session = sessionKeyFor(token);
      await ensurePushInitialized();
      const now = Date.now();
      await store.add(session, endpoint, { endpoint, p256dh, auth, createdAt: now, lastSeenAt: now, userAgent: userAgent || undefined, platform: platform || undefined });
    },
    async removePushSubscription(token, endpoint) {
      if (!token || !endpoint) return;
      await ensurePushInitialized();
      await store.remove(endpoint, sessionKeyFor(token));
    },
    removePushDevicesOfSessions: store.removeDevices,
    async sendPushToAllUiSessions(payload, options = {}) {
      const rows = await store.read();
      const invalid = await getInvalidSessionKeys();
      const targets = selectDevices(Object.entries(rows).map(([id, row]) => [id, normalize(row)]), 'endpoint', invalid);
      const sent = await Promise.all(targets.map(async ({ endpoint, p256dh, auth, platform }) => {
        const mobile = platform === 'ios' || platform === 'android';
        if (options.requireNoSse === true && visible(clients, undefined, mobile, options.suppressMobilePushWhileDesktopActive)) return false;
        await ensurePushInitialized();
        const body = JSON.stringify(payload);
        try {
          const web = await loadWebPush();
          if (!beforePushDeadline(options)) return false;
          await web.sendNotification({ endpoint, keys: { p256dh, auth } }, body);
          return true;
        } catch (error) {
          const status = failure.safeParse(error).data?.statusCode;
          if (status === 404 || status === 410) {
            if (endpoint) { await ensurePushInitialized(); await store.remove(endpoint); }
          } else console.warn('[Push] Failed to send notification:', error);
          return false;
        }
      }));
      return sent.includes(true);
    },
    updateUiVisibility: (...args) => update(clients, ...args),
    isAnyUiVisible: () => visible(clients),
    isAnyInteractiveClientVisible: desktop => visible(clients, undefined, true, desktop),
    isUiVisible: token => visible(clients, token),
    ensurePushInitialized,
    setPushInitialized(value) { initialized = value === true; },
  };
};

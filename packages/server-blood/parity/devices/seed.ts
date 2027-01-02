import { createHash } from 'node:crypto';
import { HUB_SERVER_ID, seedFiles, tokens } from '../fixtures.ts';
import { isRecord, readJson, type JsonRecord } from './json.ts';

const key = (letter: string) => `oc_client_${letter.repeat(43)}`;
export const bearers = { phone: tokens.paired, hub: tokens.hub, revoked: tokens.revoked, expired: tokens.expired, unknown: tokens.unknown,
  browser: key('f'), desktop: key('g'), plain: key('h'), quiet: key('i') };
export const files = (password: string) => {
  const seeded = seedFiles(password);
  const store = readJson(seeded['remote-clients.json'] ?? '');
  if (!isRecord(store)) throw new Error('the seeded device file must be an object');
  const clients = store.clients;
  if (!Array.isArray(clients) || !isRecord(clients[0])) throw new Error('the seeded device file needs a list of devices');
  const phone = clients[0];
  const more = (id: string, token: string, own: JsonRecord): JsonRecord => ({ ...phone, id, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: null, ...own });
  clients.push(more('client-browser-1', bearers.browser, { label: 'Invented browser', clientKind: 'browser', deviceName: 'Invented browser', devicePlatform: 'web' }),
    more('client-desktop-1', bearers.desktop, { label: 'Invented laptop', clientKind: 'desktop', deviceName: 'Invented laptop', devicePlatform: 'darwin' }),
    more('client-plain-1', bearers.plain, { label: 'Invented key', clientKind: null, authMethod: null, pairingId: null, deviceName: null, devicePlatform: null, appVersion: null }),
    more('client-quiet-1', bearers.quiet, { label: 'Invented quiet machine', clientKind: 'hub', dedupeKey: 'hub:inventedquietserver', agentsOff: true }));
  return { ...seeded, 'remote-clients.json': JSON.stringify(store, null, 2) };
};
export { HUB_SERVER_ID };

// The profile an old server left: devices of every kind, paired before the update.
import { createHash } from 'node:crypto';
import { HUB_SERVER_ID, seedFiles, tokens } from '../fixtures.ts';

const key = (letter: string) => `oc_client_${letter.repeat(43)}`;
export const bearers = { phone: tokens.paired, hub: tokens.hub, revoked: tokens.revoked, expired: tokens.expired, unknown: tokens.unknown,
  browser: key('f'), desktop: key('g'), plain: key('h'), quiet: key('i') };
export const files = (password: string): Record<string, string> => {
  const seeded = seedFiles(password);
  const store = JSON.parse(seeded['remote-clients.json'] ?? '') as { clients: Record<string, unknown>[] };
  const [phone] = store.clients;
  const more = (id: string, token: string, own: Record<string, unknown>) => ({ ...phone, id, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: null, ...own });
  store.clients.push(more('client-browser-1', bearers.browser, { label: 'Invented browser', clientKind: 'browser', deviceName: 'Invented browser', devicePlatform: 'web' }),
    more('client-desktop-1', bearers.desktop, { label: 'Invented laptop', clientKind: 'desktop', deviceName: 'Invented laptop', devicePlatform: 'darwin' }),
    // Made by hand in the settings, before kinds existed.
    more('client-plain-1', bearers.plain, { label: 'Invented key', clientKind: null, authMethod: null, pairingId: null, deviceName: null, devicePlatform: null, appVersion: null }),
    // A machine whose agents are switched off here.
    more('client-quiet-1', bearers.quiet, { label: 'Invented quiet machine', clientKind: 'hub', dedupeKey: 'hub:inventedquietserver', agentsOff: true }));
  return { ...seeded, 'remote-clients.json': JSON.stringify(store, null, 2) };
};
export { HUB_SERVER_ID };

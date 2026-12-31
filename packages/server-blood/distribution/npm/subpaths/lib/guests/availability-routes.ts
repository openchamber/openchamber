import os from 'node:os';
import express from 'express';
import { isGuestApproved, requestedGuestCapabilities } from '@openchamber/sdk';
import { guestNotifyRequestSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';
import type { Response } from '../shared/http-contracts.js';
import { onGuestCheckoutRecovered, toPublicGuest } from './catalog.js';
import { resolveGuestFolders } from './files.js';
import { hasErrorCode, hasErrorName } from './input-guards.js';
import { readExtensionStore, setGuestFolders, setGuestNotifyEnabled, updateExtensionStore } from './persist.js';
import { setGuestEnabled } from './service.js';
import { onSyncedGuestChanged } from './sync-store.js';
import type * as API from '../../../contracts/lib/guests/availability-routes.js';

const json = express.json({ limit: '16kb' });
const enabled = z.object({ enabled: z.boolean() });
const dirs = z.array(z.string().trim().min(1).max(512).refine(path => !path.includes('\0'))).max(16);
const selection = z.object({ folders: dirs });
const resolve = (paths?: string[]) => paths ? resolveGuestFolders(paths, os.homedir()) : null;
export const readInstallFolders: typeof API.readInstallFolders = value =>
  value === undefined ? undefined : resolve(dirs.safeParse(value).data);
export const readUploadFolders: typeof API.readUploadFolders = value => {
  if (value === undefined) return undefined;
  const raw = z.string().safeParse(value).data;
  if (!raw) return null;
  try { return resolve(dirs.safeParse(JSON.parse(raw)).data); }
  catch { return null; }
};
const missing = (res: Response) => res.status(404).json({ error: 'not-found' });
const invalid = (res: Response) => res.status(400).json({ error: 'invalid-request' });
const updates = { enabled: 'enabled state', folders: 'folders', 'notify-enabled': 'notification preference' } as const;
export const registerGuestAvailabilityRoutes: typeof API.registerGuestAvailabilityRoutes = (app, {
  persistPath, loadGuest, activated, deactivated, announce, guestNotifier,
}) => {
  onGuestCheckoutRecovered(persistPath, id => { void activated(id); });
  onSyncedGuestChanged(persistPath, (event, active) => active ? activated(event.guestId) : deactivated(event));
  async function answer(res: Response, id: string) {
    const guest = await loadGuest(id);
    return guest ? res.json({ guest: toPublicGuest(guest) }) : missing(res);
  }
  app.get('/api/guests/sync-removals', async (_req, res) => {
    const { pendingSyncRemovals } = await readExtensionStore(persistPath);
    res.json({ pending: Object.keys(pendingSyncRemovals ?? {}) });
  });
  app.post('/api/guests/:id/sync-removal/keep', async (req, res) => {
    const id = req.params.id;
    if (!id) return missing(res);
    let restored = false;
    await updateExtensionStore(persistPath, store => {
      if (store.pendingSyncRemovals?.[id] !== true) return null;
      const next = { ...store, pendingSyncRemovals: { ...store.pendingSyncRemovals }, disabledGuests: { ...store.disabledGuests } };
      delete next.pendingSyncRemovals[id];
      delete next.disabledGuests[id];
      restored = true;
      return next;
    }, 'user');
    if (!restored) return missing(res);
    await activated(id);
    return answer(res, id);
  });
  for (const action of ['enabled', 'folders', 'notify-enabled'] as const) {
    app.put(`/api/guests/:id/${action}`, json, async (req, res) => {
      try {
        const guest = await loadGuest(req.params.id);
        if (!guest) return missing(res);
        if (action === 'folders') {
          const folders = resolve(selection.safeParse(req.body).data?.folders);
          if (!folders) return invalid(res);
          await setGuestFolders(guest.id, persistPath, folders);
          announce();
        } else {
          const data = enabled.safeParse(req.body).data;
          if (!data) return invalid(res);
          if (action === 'enabled') {
            await setGuestEnabled(guest.id, persistPath, data.enabled);
            if (data.enabled) await activated(guest.id);
            else await deactivated({ guestId: guest.id, guestName: guest.name });
          } else {
            const requested = requestedGuestCapabilities(guest);
            if (data.enabled && (!requested.includes('notify') || !isGuestApproved({ requested, granted: guest.capabilityGrants }))) {
              return res.status(403).json({ error: 'NOT_GRANTED' });
            }
            if (!await setGuestNotifyEnabled(persistPath, guest, data.enabled)) return missing(res);
            announce();
          }
        }
        return await answer(res, guest.id);
      } catch (error) {
        const message = `Failed to update guest ${updates[action]}`;
        console.error(`${message}:`, error);
        return res.status(500).json({ error: message });
      }
    });
  }
  app.post('/api/guests/:id/notify', json, async (req, res) => {
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest) return missing(res);
      if (!guestNotifier) return res.status(503).json({ error: 'HOST_UNAVAILABLE', message: 'Extension notifications are unavailable.' });
      const body = guestNotifyRequestSchema.safeParse(req.body);
      if (!body.success) return res.status(400).json({
        error: 'HOST_REJECTED', message: body.error.issues[0]?.message ?? 'Invalid notification.',
      });
      const result = await guestNotifier.send(guest.id, body.data);
      if (result.ok) return res.json({ ok: true, result: result.result });
      if (result.retryAfter) res.setHeader('Retry-After', String(result.retryAfter));
      return res.status(result.status).json({ error: result.code, message: result.message });
    } catch (error) {
      const code = hasErrorCode(error) ? error.code : undefined;
      console.error('Failed to send guest notification:', code ?? (hasErrorName(error) ? error.name : undefined) ?? 'error');
      return res.status(500).json({ error: 'Failed to send guest notification' });
    }
  });
};

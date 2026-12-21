import os from 'node:os';

import express from 'express';
import { isGuestApproved, requestedGuestCapabilities } from '@openchamber/sdk';
import { guestNotifyRequestSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';

import type { Application, QueryValue, Response } from '../shared/http-contracts.js';
import { isRecord } from '../shared/object-guards.js';
import { onGuestCheckoutRecovered, toPublicGuest, type InstalledGuest } from './catalog.js';
import { resolveGuestFolders } from './files.js';
import { readExtensionStore, setGuestFolders, setGuestNotifyEnabled, updateExtensionStore } from './persist.js';
import { hasErrorCode, hasErrorName } from './input-guards.js';
import type { GuestNotificationEmitter } from '../notifications/guest-notify.js';
import type { JsonValue } from './contracts.js';
import type { GuestDeactivation } from './routes.js';
import { setGuestEnabled } from './service.js';
import { onSyncedGuestChanged } from './sync-store.js';

const json16 = express.json({ limit: '16kb' });

const enabledBodySchema = z.object({
  enabled: z.boolean(),
});

const foldersSchema = z.array(z.string().trim().min(1).max(512).refine((value) => !value.includes('\0'))).max(16);

type AvailabilityRoutesOptions = {
  persistPath: string;
  loadGuest: (id: string | undefined) => Promise<InstalledGuest | null>;
  activated: (guestId: string) => Promise<void>;
  deactivated: (event: GuestDeactivation) => Promise<void>;
  announce: () => void;
  guestNotifier?: Pick<GuestNotificationEmitter, 'send'> | null;
};

const readGuestFolders = (value: JsonValue | undefined): string[] | null => {
  const parsed = foldersSchema.safeParse(value);
  return parsed.success ? resolveGuestFolders(parsed.data, os.homedir()) : null;
};

export const readInstallFolders = (value: JsonValue | undefined): string[] | null | undefined => (
  value === undefined ? undefined : readGuestFolders(value)
);

export const readUploadFolders = (value: QueryValue | undefined): string[] | null | undefined => {
  if (value === undefined) return undefined;
  const raw = z.string().safeParse(value);
  if (!raw.success) return null;
  try {
    const parsed: JsonValue = JSON.parse(raw.data);
    return readGuestFolders(parsed);
  } catch {
    return null;
  }
};

export const registerGuestAvailabilityRoutes = (app: Application, { persistPath, loadGuest, activated, deactivated, announce, guestNotifier = null }: AvailabilityRoutesOptions) => {
  onGuestCheckoutRecovered(persistPath, (guestId) => { void activated(guestId); });
  onSyncedGuestChanged(persistPath, (event, active) => active ? activated(event.guestId) : deactivated(event));
  app.get('/api/guests/sync-removals', async (_req, res) => {
    const store = await readExtensionStore(persistPath);
    res.json({ pending: Object.keys(store.pendingSyncRemovals ?? {}) });
  });
  app.post('/api/guests/:id/sync-removal/keep', async (req, res) => {
    const id = req.params.id;
    if (!id) return res.status(404).json({ error: 'not-found' });
    let kept = false;
    await updateExtensionStore(persistPath, (store) => {
      if (store.pendingSyncRemovals?.[id] !== true) return null;
      kept = true;
      const { [id]: _removal, ...pendingSyncRemovals } = store.pendingSyncRemovals;
      const { [id]: _disabled, ...disabledGuests } = store.disabledGuests ?? {};
      return { ...store, pendingSyncRemovals, disabledGuests };
    }, 'user');
    if (!kept) return res.status(404).json({ error: 'not-found' });
    await activated(id);
    return answerGuest(res, id);
  });
  const answerGuest = async (res: Response, id: string) => {
    const next = await loadGuest(id);
    if (!next) {
      return res.status(404).json({ error: 'not-found' });
    }
    return res.json({ guest: toPublicGuest(next) });
  };

  app.put('/api/guests/:id/enabled', json16, async (req, res) => {
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest) {
        return res.status(404).json({ error: 'not-found' });
      }
      const parsed = enabledBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'invalid-request' });
      }
      await setGuestEnabled(guest.id, persistPath, parsed.data.enabled);
      if (parsed.data.enabled) {
        await activated(guest.id);
      } else {
        await deactivated({ guestId: guest.id, guestName: guest.name });
      }
      return await answerGuest(res, guest.id);
    } catch (error) {
      console.error('Failed to update guest enabled state:', error);
      return res.status(500).json({ error: 'Failed to update guest enabled state' });
    }
  });

  app.put<JsonValue | undefined>('/api/guests/:id/folders', json16, async (req, res) => {
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest) {
        return res.status(404).json({ error: 'not-found' });
      }
      const folders = readGuestFolders(isRecord(req.body) ? req.body.folders : undefined);
      if (!folders) {
        return res.status(400).json({ error: 'invalid-request' });
      }
      await setGuestFolders(guest.id, persistPath, folders);
      announce();
      return await answerGuest(res, guest.id);
    } catch (error) {
      console.error('Failed to update guest folders:', error);
      return res.status(500).json({ error: 'Failed to update guest folders' });
    }
  });

  app.put('/api/guests/:id/notify-enabled', json16, async (req, res) => {
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest) {
        return res.status(404).json({ error: 'not-found' });
      }
      const parsed = enabledBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'invalid-request' });
      }
      const requested = requestedGuestCapabilities(guest);
      if (parsed.data.enabled && (!requested.includes('notify') || !isGuestApproved({ requested, granted: guest.capabilityGrants }))) {
        return res.status(403).json({ error: 'NOT_GRANTED' });
      }
      if (!await setGuestNotifyEnabled(persistPath, guest, parsed.data.enabled)) {
        return res.status(404).json({ error: 'not-found' });
      }
      announce();
      return await answerGuest(res, guest.id);
    } catch (error) {
      console.error('Failed to update guest notification preference:', error);
      return res.status(500).json({ error: 'Failed to update guest notification preference' });
    }
  });

  app.post('/api/guests/:id/notify', json16, async (req, res) => {
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest) {
        return res.status(404).json({ error: 'not-found' });
      }
      if (!guestNotifier) {
        return res.status(503).json({ error: 'HOST_UNAVAILABLE', message: 'Extension notifications are unavailable.' });
      }
      const parsed = guestNotifyRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'HOST_REJECTED', message: parsed.error.issues[0]?.message ?? 'Invalid notification.' });
      }
      const outcome = await guestNotifier.send(guest.id, parsed.data);
      if (!outcome.ok) {
        if (outcome.retryAfter) res.setHeader('Retry-After', String(outcome.retryAfter));
        return res.status(outcome.status).json({ error: outcome.code, message: outcome.message });
      }
      return res.json({ ok: true, result: outcome.result });
    } catch (error) {
      console.error('Failed to send guest notification:', (hasErrorCode(error) ? error.code : undefined) ?? (hasErrorName(error) ? error.name : undefined) ?? 'error');
      return res.status(500).json({ error: 'Failed to send guest notification' });
    }
  });
};

import express from 'express';
import { z } from 'zod';
import type * as API from '../../../contracts/lib/guests/update-routes.js';
import { toPublicGuest } from './catalog.js';
import { checkAllGuestUpdates, updateGuest, withGuestUpdate } from './updates.js';
export type { GuestUpdateErrorResponse } from '../../../contracts/lib/guests/update-routes.js';

const check = z.object({ force: z.boolean().optional() });
export const registerGuestUpdateRoutes: typeof API.registerGuestUpdateRoutes = (app, options) => {
  const { persistPath, gitAccounts, openchamberVersion, loadGuest, packageChanged, resolveGitBinaryForSpawn } = options;
  app.post('/api/guests/updates/check', express.json({ limit: '16kb' }), async (req, res) => {
    try {
      const input = check.safeParse(req.body ?? {});
      if (!input.success) return res.status(400).json({ error: 'invalid-request' });
      const updates = await checkAllGuestUpdates({ persistPath, gitAccounts, gitBinary: resolveGitBinaryForSpawn(), force: Boolean(input.data.force) });
      res.json({ updates });
    } catch (error) {
      console.error('Failed to check guest updates:', error);
      res.status(500).json({ error: 'Failed to check guest updates' });
    }
  });
  app.post('/api/guests/:id/update', async (req, res) => {
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest) return res.status(404).json({ error: 'not-found' });
      const result = await updateGuest({ guest, origin: guest.gitOrigin, persistPath, gitAccounts, openchamberVersion, gitBinary: resolveGitBinaryForSpawn() });
      if (!result.ok) {
        const { code: error, required } = result;
        return res.status(400).json(error === 'host-too-old' && required ? { error, required } : { error });
      }
      await packageChanged(guest.id);
      const installed = await loadGuest(guest.id);
      if (!installed) return res.status(404).json({ error: 'not-found' });
      res.json({ guest: toPublicGuest(withGuestUpdate(installed, persistPath)) });
    } catch (error) {
      console.error('Failed to update guest:', error);
      res.status(500).json({ error: 'Failed to update guest' });
    }
  });
};

import express from 'express';
import { z } from 'zod';
import { requestedGuestCapabilities, isGuestApproved } from '@openchamber/sdk';
import { patchGuestAuth } from './auth-store.js';
import { toGuestAuthResponse } from './host-session.js';
import { acceptsSetting } from './settings.js';
import type * as API from '../../../contracts/lib/guests/settings-routes.js';

const update = z.strictObject({ id: z.string(), value: z.string(), secret: z.boolean() });
export const registerExtensionSettingsRoute: typeof API.registerExtensionSettingsRoute = (app, { authPath, loadGuest, trackers }) => {
  app.patch('/api/guests/:id/settings', express.json({ limit: '16kb' }), async (req, res) => {
    const invalid = () => res.status(400).json({ error: 'invalid-settings' });
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest?.settings) return res.status(404).json({ error: 'not-found' });
      if (guest.enabled === false || guest.enterpriseBlocked?.length || !isGuestApproved({
        requested: requestedGuestCapabilities(guest), granted: guest.capabilityGrants,
      })) return res.status(403).json({ error: 'disabled' });
      const data = update.safeParse(req.body).data;
      if (!data) return invalid();
      const { id, secret, value } = data;
      const field = guest.settings.flatMap(section => section.fields).find(entry => entry.id === id);
      if (!field || (field.type === 'text' && field.secret === true) !== secret || !acceptsSetting(field, value)) return invalid();
      const saved = await patchGuestAuth(guest.id, current => ({
        extensionSettings: { ...current?.extensionSettings, [id]: { value, secret } },
      }), authPath);
      res.json(await toGuestAuthResponse(guest.integration, saved, trackers, guest.settings));
    } catch { res.status(500).json({ error: 'Failed to save guest settings' }); }
  });
};

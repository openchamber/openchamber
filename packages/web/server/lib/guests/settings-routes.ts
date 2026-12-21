import express from 'express';
import { z } from 'zod';
import { isGuestApproved, requestedGuestCapabilities } from '@openchamber/sdk';
import type { Application } from '../shared/http-contracts.js';
import type { TrackerRegistry } from '../trackers/tracker-contract.js';
import type { InstalledGuest } from './catalog.js';
import { patchGuestAuth } from './auth-store.js';
import { toGuestAuthResponse } from './host-session.js';
import { acceptsSetting } from './settings.js';

const settingUpdate = z.object({ id: z.string(), value: z.string(), secret: z.boolean() }).strict();

type Options = {
  authPath: string;
  loadGuest: (id: string | undefined) => Promise<InstalledGuest | null>;
  trackers: TrackerRegistry | null;
};

export const registerExtensionSettingsRoute = (app: Application, { authPath, loadGuest, trackers }: Options) => {
  app.patch('/api/guests/:id/settings', express.json({ limit: '16kb' }), async (req, res) => {
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest?.settings) return res.status(404).json({ error: 'not-found' });
      if (guest.enabled === false || guest.enterpriseBlocked?.length
        || !isGuestApproved({ requested: requestedGuestCapabilities(guest), granted: guest.capabilityGrants })) {
        return res.status(403).json({ error: 'disabled' });
      }
      const update = settingUpdate.safeParse(req.body);
      if (!update.success) return res.status(400).json({ error: 'invalid-settings' });
      const { id, value, secret } = update.data;
      const field = guest.settings.flatMap((section) => section.fields).find((item) => item.id === id);
      if (!field || secret !== (field.type === 'text' && field.secret === true) || !acceptsSetting(field, value)) {
        return res.status(400).json({ error: 'invalid-settings' });
      }
      const stored = await patchGuestAuth(guest.id, (current) => ({
        extensionSettings: { ...current?.extensionSettings, [id]: { value, secret } },
      }), authPath);
      res.json(await toGuestAuthResponse(guest.integration, stored, trackers, guest.settings));
    } catch {
      res.status(500).json({ error: 'Failed to save guest settings' });
    }
  });
};

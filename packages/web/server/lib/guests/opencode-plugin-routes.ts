import fs from 'node:fs/promises';

import express from 'express';
import { requestedGuestCapabilities, resolveOpenCodePluginEntry } from '@openchamber/sdk';

import type { Application } from '../shared/http-contracts.js';
import type { InstalledGuest } from './catalog.js';
import { enterpriseBlockedCapabilities } from './enterprise.js';
import { hasErrorCode, hasErrorMessage } from './input-guards.js';
import { resolveOpenCodePluginFolder } from './opencode-plugin.js';
import { readGuestPluginOptions, updateGuestPluginOptions } from './opencode-plugin-options.js';
import type { PluginSecretVault } from './plugin-secret-vault.js';

const json96 = express.json({ limit: '96kb' });

type OpenCodePluginRoutesOptions = {
  pluginOptionsPath: string;
  pluginSecretVault?: PluginSecretVault | undefined;
  loadGuest: (id: string | undefined) => Promise<InstalledGuest | null>;
  announce: () => void;
  onPluginOptionsChanged: (guestId: string) => void;
  opencodePlugins: {
    delivery: () => string;
    supportsSecrets?: (() => boolean | null) | undefined;
    addGlobalEntry: (directory: string) => { path: string; added: boolean };
    refreshManagedConfig?: (() => Promise<{ updated: boolean }>) | undefined;
  };
};

const pluginRefusal = (guest: InstalledGuest) => {
  if (guest.enterpriseBlocked?.includes('opencodePlugin')) return { status: 403, body: { error: 'enterprise-mode' } };
  const approved = requestedGuestCapabilities(guest).every((capability) => guest.capabilityGrants.includes(capability));
  if (guest.enabled === false || !approved || !guest.capabilityGrants.includes('opencodePlugin')) {
    return { status: 409, body: { error: 'inactive' } };
  }
  return null;
};

export const registerGuestOpenCodePluginRoutes = (
  app: Application,
  { pluginOptionsPath, pluginSecretVault, loadGuest, announce, onPluginOptionsChanged, opencodePlugins }: OpenCodePluginRoutesOptions,
) => {
  const supportsSecrets = opencodePlugins.supportsSecrets ?? (() => true);
  app.post('/api/guests/:id/opencode-plugin/global-config', async (req, res) => {
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest) return res.status(404).json({ error: 'not-found' });
      if (!guest.opencodePlugin) return res.status(404).json({ error: 'no-plugin' });
      const refused = pluginRefusal(guest);
      if (refused) {
        return res.status(refused.status).json(refused.body);
      }
      const delivery = opencodePlugins.delivery();
      if (delivery !== 'restart' && delivery !== 'none') {
        return res.status(409).json({ error: 'not-needed', delivery });
      }
      const pluginEntry = resolveOpenCodePluginEntry(guest.opencodePlugin);
      const directory = pluginEntry ? await resolveOpenCodePluginFolder(fs, guest.packageRoot, pluginEntry) : null;
      if (!directory) {
        return res.status(409).json({ error: 'plugin-missing' });
      }
      const current = await loadGuest(guest.id);
      if (!current) return res.status(404).json({ error: 'not-found' });
      if (!current.opencodePlugin) return res.status(404).json({ error: 'no-plugin' });
      const refusedNow = pluginRefusal(current);
      if (refusedNow) {
        return res.status(refusedNow.status).json(refusedNow.body);
      }
      if (enterpriseBlockedCapabilities(current, { source: current.source, gitUrl: current.gitOrigin?.url }).includes('opencodePlugin')) {
        return res.status(403).json({ error: 'enterprise-mode' });
      }
      let written;
      try {
        written = opencodePlugins.addGlobalEntry(directory);
      } catch (error) {
        if (hasErrorCode(error) && error.code === 'CONFIG_INVALID') {
          return res.status(409).json({ error: 'config-invalid', message: hasErrorMessage(error) ? error.message : undefined });
        }
        throw error;
      }
      if (written.added) announce();
      res.json({ path: written.path });
    } catch (error) {
      console.error('Failed to add an extension plugin to the global OpenCode config:', error);
      res.status(500).json({ error: 'write-failed', message: (hasErrorMessage(error) ? error.message : undefined) ?? 'Failed to write the OpenCode config.' });
    }
  });

  app.get('/api/guests/:id/opencode-plugin/options', async (req, res) => {
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest) return res.status(404).json({ error: 'not-found' });
      if (!guest.opencodePlugin) return res.status(404).json({ error: 'no-plugin' });
      const projected = await readGuestPluginOptions(guest, pluginOptionsPath, pluginSecretVault, true);
      const support = supportsSecrets();
      if (projected.secretStorage && !support) projected.secretStorage = support === null ? 'starting' : 'unsupported';
      res.json({ ...projected, delivery: opencodePlugins.delivery() });
    } catch (error) {
      console.error('Failed to read OpenCode plugin options:', error);
      res.status(500).json({ error: 'Failed to read OpenCode plugin options' });
    }
  });

  app.put('/api/guests/:id/opencode-plugin/options', json96, async (req, res) => {
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest) return res.status(404).json({ error: 'not-found' });
      if (!guest.opencodePlugin) return res.status(404).json({ error: 'no-plugin' });
      if (guest.enterpriseBlocked?.includes('opencodePlugin')) {
        return res.status(403).json({ error: 'enterprise-mode' });
      }
      const updated = await updateGuestPluginOptions({
        guest, update: req.body, persistPath: pluginOptionsPath, vault: pluginSecretVault,
        includeStorage: true, supportsSecrets: supportsSecrets() === true,
      });
      if (!updated.ok) {
        return res.status(updated.error === 'vault-unavailable' ? 503 : 400).json({ error: updated.error, message: updated.message });
      }
      const delivery = opencodePlugins.delivery();
      const support = supportsSecrets();
      if (updated.projected.secretStorage && !support) updated.projected.secretStorage = support === null ? 'starting' : 'unsupported';
      const active = pluginRefusal(guest) === null;
      let applied = false;
      if (active && delivery === 'file' && opencodePlugins.refreshManagedConfig) {
        const refreshed = await opencodePlugins.refreshManagedConfig();
        applied = refreshed.updated;
      }
      try {
        onPluginOptionsChanged(guest.id);
      } catch (error) {
        console.warn('Failed to announce a plugin options change:', (hasErrorMessage(error) ? error.message : undefined) ?? error);
      }
      res.json({ ...updated.projected, applied, delivery });
    } catch (error) {
      console.error('Failed to update OpenCode plugin options:', error);
      res.status(500).json({ error: 'Failed to update OpenCode plugin options' });
    }
  });
};

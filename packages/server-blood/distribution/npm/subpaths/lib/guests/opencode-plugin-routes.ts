import fs from 'node:fs/promises';
import express from 'express';
import { requestedGuestCapabilities, resolveOpenCodePluginEntry } from '@openchamber/sdk';
import { binding } from '../../native.js';
import { enterpriseBlockedCapabilities } from './enterprise.js';
import { hasErrorCode, hasErrorMessage } from './input-guards.js';
import { resolveOpenCodePluginFolder } from './opencode-plugin.js';
import { readGuestPluginOptions, updateGuestPluginOptions } from './opencode-plugin-options.js';
import type * as API from '../../../contracts/lib/guests/opencode-plugin-routes.js';

type Options = Parameters<typeof API.registerGuestOpenCodePluginRoutes>[1];
type Guest = NonNullable<Awaited<ReturnType<Options['loadGuest']>>>;
type Snapshot = Awaited<ReturnType<typeof readGuestPluginOptions>>;
const check = binding<(guest: Guest, requested: ReturnType<typeof requestedGuestCapabilities>) =>
  200 | 403 | 409>('spaces.pluginStatus');
const status = (guest: Guest) => check(guest, requestedGuestCapabilities(guest));
function inspect(guest: Guest | null) {
  if (!guest?.opencodePlugin) return { status: 404, error: guest ? 'no-plugin' : 'not-found' } as const;
  const code = status(guest);
  if (code !== 200) return { status: code, error: code === 403 ? 'enterprise-mode' : 'inactive' } as const;
  return { status: 200, guest } as const;
}
const base = '/api/guests/:id/opencode-plugin';
export const registerGuestOpenCodePluginRoutes: typeof API.registerGuestOpenCodePluginRoutes = (app, {
  pluginOptionsPath, pluginSecretVault, loadGuest, announce, onPluginOptionsChanged, opencodePlugins: plugins,
}) => {
  const support = plugins.supportsSecrets ?? (() => true);
  function project(snapshot: Snapshot) {
    const available = support();
    if (snapshot.secretStorage && !available) snapshot.secretStorage = available === null ? 'starting' : 'unsupported';
    return snapshot;
  }
  app.post(`${base}/global-config`, async (req, res) => {
    try {
      const first = inspect(await loadGuest(req.params.id));
      if (first.status !== 200) return res.status(first.status).json({ error: first.error });
      const delivery = plugins.delivery();
      if (!['restart', 'none'].includes(delivery)) return res.status(409).json({ error: 'not-needed', delivery });
      const entry = resolveOpenCodePluginEntry(first.guest.opencodePlugin);
      const directory = entry && await resolveOpenCodePluginFolder(fs, first.guest.packageRoot, entry);
      if (!directory) return res.status(409).json({ error: 'plugin-missing' });
      const second = inspect(await loadGuest(first.guest.id));
      if (second.status !== 200) return res.status(second.status).json({ error: second.error });
      const { guest } = second;
      const blocked = enterpriseBlockedCapabilities(guest, { source: guest.source, gitUrl: guest.gitOrigin?.url });
      if (blocked.includes('opencodePlugin')) return res.status(403).json({ error: 'enterprise-mode' });
      let written;
      try { written = plugins.addGlobalEntry(directory); }
      catch (error) {
        if (!hasErrorCode(error) || error.code !== 'CONFIG_INVALID') throw error;
        return res.status(409).json({ error: 'config-invalid', message: hasErrorMessage(error) ? error.message : undefined });
      }
      if (written.added) announce();
      res.json({ path: written.path });
    } catch (error) {
      console.error('Failed to add an extension plugin to the global OpenCode config:', error);
      const message = hasErrorMessage(error) ? error.message : undefined;
      res.status(500).json({ error: 'write-failed', message: message ?? 'Failed to write the OpenCode config.' });
    }
  });
  app.get(`${base}/options`, async (req, res) => {
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest?.opencodePlugin) return res.status(404).json({ error: guest ? 'no-plugin' : 'not-found' });
      const options = await readGuestPluginOptions(guest, pluginOptionsPath, pluginSecretVault, true);
      res.json({ ...project(options), delivery: plugins.delivery() });
    } catch (error) {
      console.error('Failed to read OpenCode plugin options:', error);
      res.status(500).json({ error: 'Failed to read OpenCode plugin options' });
    }
  });
  app.put(`${base}/options`, express.json({ limit: '96kb' }), async (req, res) => {
    try {
      const guest = await loadGuest(req.params.id);
      if (!guest?.opencodePlugin) return res.status(404).json({ error: guest ? 'no-plugin' : 'not-found' });
      if (guest.enterpriseBlocked?.includes('opencodePlugin')) return res.status(403).json({ error: 'enterprise-mode' });
      const result = await updateGuestPluginOptions({ guest, update: req.body, persistPath: pluginOptionsPath,
        vault: pluginSecretVault, includeStorage: true, supportsSecrets: support() === true });
      if (!result.ok) {
        const { error, message } = result;
        return res.status(error === 'vault-unavailable' ? 503 : 400).json({ error, message });
      }
      const delivery = plugins.delivery();
      const options = project(result.projected);
      const applied = status(guest) === 200 && delivery === 'file' && plugins.refreshManagedConfig
        ? (await plugins.refreshManagedConfig()).updated : false;
      try { onPluginOptionsChanged(guest.id); }
      catch (error) { console.warn('Failed to announce a plugin options change:', hasErrorMessage(error) ? error.message ?? error : error); }
      res.json({ ...options, applied, delivery });
    } catch (error) {
      console.error('Failed to update OpenCode plugin options:', error);
      res.status(500).json({ error: 'Failed to update OpenCode plugin options' });
    }
  });
};

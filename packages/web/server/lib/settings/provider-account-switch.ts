import { z } from 'zod';
import type { Application } from '../shared/http-contracts.js';
import type { createSettingsRuntime } from './settings-runtime.js';

const route = '/api/config/provider-account-switch/:providerId';
const providers = z.array(z.string()).default([]);
const change = z.strictObject({ enabled: z.boolean() });

export function registerProviderAccountSwitch(app: Application, settings: Pick<ReturnType<typeof createSettingsRuntime>, 'readSettingsFromDiskMigrated' | 'persistResolvedSettings'>) {
  app.get(route, async (req, res) => {
    const provider = req.params.providerId;
    if (!provider) return res.sendStatus(400);
    try {
      const current = await settings.readSettingsFromDiskMigrated();
      return res.json({ enabled: providers.parse(current?.accountSwitchProviders).includes(provider) });
    } catch { return res.sendStatus(500); }
  });
  app.put(route, async (req, res) => {
    const parsed = change.safeParse(req.body);
    if (!parsed.success) return res.sendStatus(400);
    const provider = req.params.providerId;
    if (!provider) return res.sendStatus(400);
    try {
      const saved = await settings.persistResolvedSettings((current) => {
        const selected = new Set(providers.parse(current.accountSwitchProviders));
        if (parsed.data.enabled) selected.add(provider);
        else selected.delete(provider);
        return { accountSwitchProviders: [...selected] };
      });
      return res.json({ enabled: providers.parse(saved.accountSwitchProviders).includes(provider) });
    } catch { return res.sendStatus(500); }
  });
}

import { z } from 'zod';
import { binding } from '../../native.js';
import type { registerProviderAccountSwitch as Register } from '../../../contracts/lib/settings/provider-account-switch.js';

const select = binding<(providers: string[], provider: string, enabled: boolean) => string[]>('preferences.providers');
const list = z.array(z.string()).default([]);
const update = z.strictObject({ enabled: z.boolean() });
const route = '/api/config/provider-account-switch/:providerId';
export const registerProviderAccountSwitch: typeof Register = (app, settings) => {
  app.get(route, async (req, res) => {
    const id = req.params.providerId;
    if (!id) return res.sendStatus(400);
    try {
      const current = await settings.readSettingsFromDiskMigrated();
      return res.json({ enabled: list.parse(current?.accountSwitchProviders).includes(id) });
    } catch { return res.sendStatus(500); }
  });
  app.put(route, async (req, res) => {
    const parsed = update.safeParse(req.body);
    const id = req.params.providerId;
    if (!parsed.success || !id) return res.sendStatus(400);
    try {
      const saved = await settings.persistResolvedSettings(current => ({
        accountSwitchProviders: select(list.parse(current.accountSwitchProviders), id, parsed.data.enabled),
      }));
      return res.json({ enabled: list.parse(saved.accountSwitchProviders).includes(id) });
    } catch { return res.sendStatus(500); }
  });
};

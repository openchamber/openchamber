import { z } from 'zod';
import { customProviderIcon } from '../settings/provider-appearance-settings.js';
import { providerLogoId } from './provider-logo-id.js';
import type { SettingsDocument } from '../../../contracts/lib/settings/settings-helpers.js';
import type { registerProviderIcons as Register } from '../../../contracts/lib/appearance/provider-icon-routes.js';

const route = '/api/config/provider-icon/:providerId';
const icons = z.record(z.string(), customProviderIcon).default({});
const change = z.strictObject({ icon: customProviderIcon.nullable() });
const iconOf = (value: SettingsDocument[string], id: string) => new Map(Object.entries(icons.parse(value))).get(id) ?? null;

export const registerProviderIcons: typeof Register = (app, settings) => {
  app.get(route, async (req, res) => {
    const id = providerLogoId.safeParse(req.params.providerId).data;
    if (!id) return res.sendStatus(400);
    try {
      return res.json({ icon: iconOf((await settings.readSettingsFromDiskMigrated()).customProviderIcons, id) });
    } catch { return res.sendStatus(500); }
  });
  app.put(route, async (req, res) => {
    const id = providerLogoId.safeParse(req.params.providerId).data;
    const { data } = change.safeParse(req.body);
    if (!id || !data) return res.sendStatus(400);
    try {
      const saved = await settings.persistResolvedSettings(current => {
        const next = new Map(Object.entries(icons.parse(current.customProviderIcons)));
        if (data.icon) next.set(id, data.icon);
        else next.delete(id);
        return { customProviderIcons: Object.fromEntries(next) };
      });
      return iconOf(saved.customProviderIcons, id) === data.icon ? res.json(data) : res.sendStatus(409);
    } catch { return res.sendStatus(500); }
  });
};

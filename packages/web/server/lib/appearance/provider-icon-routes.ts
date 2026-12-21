import { z } from 'zod';
import { customProviderIcon } from '../settings/settings-helpers.js';
import type { createSettingsRuntime } from '../settings/settings-runtime.js';
import type { Application } from '../shared/http-contracts.js';
import { providerLogoId } from './provider-logo-id.js';

const route = '/api/config/provider-icon/:providerId';
const icons = z.record(z.string(), customProviderIcon).default({});
const change = z.strictObject({ icon: customProviderIcon.nullable() });

export function registerProviderIcons(app: Application, storage: Pick<ReturnType<typeof createSettingsRuntime>, 'readSettingsFromDiskMigrated' | 'persistResolvedSettings'>) {
  app.get(route, async (req, res) => {
    const id = providerLogoId.safeParse(req.params.providerId).data;
    if (!id) return res.sendStatus(400);
    try {
      const current = icons.parse((await storage.readSettingsFromDiskMigrated()).customProviderIcons);
      return res.json({ icon: Object.hasOwn(current, id) ? current[id] : null });
    } catch { return res.sendStatus(500); }
  });
  app.put(route, async (req, res) => {
    const id = providerLogoId.safeParse(req.params.providerId).data;
    const body = change.safeParse(req.body);
    if (!id || !body.success) return res.sendStatus(400);
    try {
      const saved = await storage.persistResolvedSettings((current) => {
        const next = new Map(Object.entries(icons.parse(current.customProviderIcons)));
        if (body.data.icon === null) next.delete(id);
        else next.set(id, body.data.icon);
        return { customProviderIcons: Object.fromEntries(next) };
      });
      const result = icons.parse(saved.customProviderIcons);
      return (Object.hasOwn(result, id) ? result[id] : null) === body.data.icon ? res.json(body.data) : res.sendStatus(409);
    } catch { return res.sendStatus(500); }
  });
}

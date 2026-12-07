import { z } from 'zod';
import type { Application } from '../shared/http-contracts.js';
import type { createSettingsRuntime } from './settings-runtime.js';
import { HIDDEN_MODELS_MAX } from './settings-helpers.js';

const route = '/api/config/model-visibility';
const refs = z.array(z.object({ providerID: z.string(), modelID: z.string() })).default([]);
const update = z.strictObject({
  providerID: z.string().min(1), modelIDs: z.array(z.string().min(1)),
  action: z.enum(['hide', 'show', 'replace']),
});

export function registerModelVisibility(app: Application, storage: Pick<ReturnType<typeof createSettingsRuntime>, 'readSettingsFromDiskMigrated' | 'persistResolvedSettings'>) {
  app.get(route, async (_req, res) => {
    try {
      const settings = await storage.readSettingsFromDiskMigrated();
      return res.json(refs.parse(settings?.hiddenModels));
    } catch { return res.sendStatus(500); }
  });
  app.put(route, async (req, res) => {
    const parsed = update.safeParse(req.body);
    if (!parsed.success) return res.sendStatus(400);
    const { providerID, modelIDs, action } = parsed.data;
    const selected = new Set(modelIDs);
    try {
      const settings = await storage.persistResolvedSettings((current) => {
        const kept = refs.parse(current.hiddenModels).filter((entry) => entry.providerID !== providerID || (action !== 'replace' && !selected.has(entry.modelID)));
        const additions = action === 'show' ? [] : [...selected].map((modelID) => ({ providerID, modelID }));
        if (additions.length + kept.length > HIDDEN_MODELS_MAX) throw new RangeError('Too many hidden models');
        return { hiddenModels: [...additions, ...kept] };
      });
      return res.json(refs.parse(settings.hiddenModels));
    } catch (error) { return res.sendStatus(error instanceof RangeError ? 422 : 500); }
  });
}

import { z } from 'zod';
import { binding } from '../../native.js';
import { HIDDEN_MODELS_MAX } from './settings-helpers.js';
import type { registerModelVisibility as Register } from '../../../contracts/lib/settings/model-visibility.js';

const models = z.array(z.object({ providerID: z.string(), modelID: z.string() })).default([]);
const update = z.strictObject({
  providerID: z.string().min(1), modelIDs: z.array(z.string().min(1)), action: z.enum(['hide', 'show', 'replace']),
});
type Models = z.infer<typeof models>;
const select = binding<(hidden: Models, provider: string, ids: string[], action: string) => Models>('settings.visibleModels');
const route = '/api/config/model-visibility';

export const registerModelVisibility: typeof Register = (app, settings) => {
  app.get(route, async (_req, res) => {
    try {
      const current = await settings.readSettingsFromDiskMigrated();
      return res.json(models.parse(current?.hiddenModels));
    } catch { return res.sendStatus(500); }
  });
  app.put(route, async (req, res) => {
    const { data } = update.safeParse(req.body);
    if (!data) return res.sendStatus(400);
    try {
      const saved = await settings.persistResolvedSettings(current => {
        const hiddenModels = select(models.parse(current.hiddenModels), data.providerID, data.modelIDs, data.action);
        if (hiddenModels.length > HIDDEN_MODELS_MAX) throw new RangeError('Too many hidden models');
        return { hiddenModels };
      });
      return res.json(models.parse(saved.hiddenModels));
    } catch (error) { return res.sendStatus(error instanceof RangeError ? 422 : 500); }
  });
};

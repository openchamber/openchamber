import { z } from 'zod';
import { binding } from '../../native.js';
import type { registerSettingsProjections as Register } from '../../../contracts/lib/opencode/settings-projections.js';
import type { JsonObject } from '../shared/json-values.js';

const source = binding<(value: string, replacement?: string) => string>('core.catalogSource');
const behavior = z.object({
  globalBehaviorPrompt: z.string().optional(), responseStyleEnabled: z.boolean().optional(),
  responseStylePreset: z.string().optional(), responseStyleCustomInstructions: z.string().optional(),
});
const catalogs = z.array(z.object({
  id: z.string().min(1), label: z.string().min(1), source: z.string().min(1),
  subpath: z.string().optional(), gitIdentityId: z.string().optional(),
}));
const stored = z.object({ skillCatalogs: catalogs.default([]) });
type Options = NonNullable<Parameters<Parameters<typeof Register>[1]['readSettingsFromDiskMigrated']>[0]>;
export const registerSettingsProjections: typeof Register = (app, storage, surface) => {
  function register<T extends JsonObject>(path: string, read: z.ZodType, write: z.ZodType<T>,
    save: (update: T, options: Options) => ReturnType<typeof storage.persistSettings> = (update, options) => storage.persistSettings(update, options)) {
    app.get(path, async (req, res) => {
      try {
        const settings = await storage.readSettingsFromDiskMigrated({ surface: surface(req) });
        return res.json(read.parse(settings ?? {}));
      } catch { return res.sendStatus(500); }
    });
    app.put(path, async (req, res) => {
      const parsed = write.safeParse(req.body);
      if (!parsed.success) return res.sendStatus(400);
      try {
        await save(parsed.data, { surface: surface(req) });
        return res.sendStatus(204);
      } catch { return res.sendStatus(500); }
    });
  }
  register('/api/behavior/settings', behavior, behavior.strict());
  register('/api/config/skills-catalog-settings', stored.transform(({ skillCatalogs }) => ({
    skillCatalogs: skillCatalogs.map(row => ({ ...row, source: source(row.source) })),
  })), z.strictObject({ skillCatalogs: catalogs.refine(rows => rows.every(row => source(row.source) === row.source)) }),
  async ({ skillCatalogs }, options) => {
    const settings = stored.parse(await storage.readSettingsFromDiskMigrated(options) ?? {});
    const original = new Map(settings.skillCatalogs.map(row => [row.id, row.source]));
    return storage.persistSettings({ skillCatalogs: skillCatalogs.map(row => {
      const first = original.get(row.id);
      return first ? { ...row, source: source(first, row.source) } : row;
    }) }, options);
  });
};

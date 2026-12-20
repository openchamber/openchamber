import { z } from 'zod';
import type { Application, Request } from '../shared/http-contracts.js';
import type { JsonObject } from '../shared/json-values.js';
import type { OpenCodeRouteDependencies } from './routes.js';

type Storage = Pick<OpenCodeRouteDependencies<{ opencodeBinary?: unknown } | null, unknown>, 'readSettingsFromDiskMigrated' | 'persistSettings'>;
const catalogs = z.array(z.object({
  id: z.string().min(1), label: z.string().min(1), source: z.string().min(1),
  subpath: z.string().optional(), gitIdentityId: z.string().optional(),
}));
function publicCatalogSource(source: string) {
  const url = URL.parse(source);
  if (!url) return source.includes('://') ? '' : source;
  if (!url.username && !url.password) return source;
  url.username = '';
  url.password = '';
  return url.href;
}
const behavior = z.object({
  globalBehaviorPrompt: z.string().optional(), responseStyleEnabled: z.boolean().optional(),
  responseStylePreset: z.string().optional(), responseStyleCustomInstructions: z.string().optional(),
});
type SettingsOptions = NonNullable<Parameters<Storage['readSettingsFromDiskMigrated']>[0]>;
export function registerSettingsProjections(app: Application, storage: Storage, settingsSurfaceOf: (req: Request) => Exclude<SettingsOptions['surface'], undefined>) {
  function projection<Update extends JsonObject>(path: string, read: z.ZodType, write: z.ZodType<Update>,
    save: (update: Update, options: SettingsOptions) => Promise<void> = async (update, options) => { await storage.persistSettings(update, options); }) {
    app.get(path, async (req, res) => {
      try {
        const document = await storage.readSettingsFromDiskMigrated({ surface: settingsSurfaceOf(req) });
        return res.json(read.parse(document ?? {}));
      } catch {
        return res.sendStatus(500);
      }
    });
    app.put(path, async (req, res) => {
      const update = write.safeParse(req.body);
      if (!update.success) return res.sendStatus(400);
      try {
        await save(update.data, { surface: settingsSurfaceOf(req) });
        return res.sendStatus(204);
      } catch {
        return res.sendStatus(500);
      }
    });
  }
  projection('/api/behavior/settings', behavior, behavior.strict());
  projection('/api/config/skills-catalog-settings', z.object({ skillCatalogs: catalogs.default([]).transform((rows) =>
    rows.map((row) => ({ ...row, source: publicCatalogSource(row.source) }))) }), z.strictObject({
    skillCatalogs: catalogs.refine((rows) => rows.every((row) => row.source === publicCatalogSource(row.source))),
  }), async (update, options) => {
    const stored = z.object({ skillCatalogs: catalogs.default([]) }).parse(await storage.readSettingsFromDiskMigrated(options) ?? {});
    const sources = new Map(stored.skillCatalogs.map(({ id, source }) => [id, source]));
    const skillCatalogs = update.skillCatalogs.map((row) => {
      const original = sources.get(row.id);
      return original && row.source === publicCatalogSource(original) ? { ...row, source: original } : row;
    });
    await storage.persistSettings({ skillCatalogs }, options);
  });
}

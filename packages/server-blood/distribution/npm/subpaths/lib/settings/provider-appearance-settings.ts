import { z } from 'zod';
import { PROVIDER_LOGO_MIMES } from '../appearance/provider-logo-routes.js';
import type { SettingsDocument } from '../../../contracts/lib/settings/settings-helpers.js';

const provider = z.string().trim().min(1).max(128);
export const customProviderIcon = z.enum(['server', 'cloud', 'database', 'terminal', 'code', 'ai']);
export const customProviderIconsSchema = z.record(provider, customProviderIcon);
export const customProviderLogosSchema = z.record(provider, z.object({
  mime: z.enum(PROVIDER_LOGO_MIMES), updatedAt: z.number().int().positive(),
}));

function keepValid<Entry>(input: SettingsDocument[string], schema: z.ZodType<Record<string, Entry>>) {
  const { data } = z.record(z.string(), z.unknown()).safeParse(input);
  if (!data) return undefined;
  const kept: Record<string, Entry> = {};
  for (const [id, value] of Object.entries(data).slice(0, 256)) Object.assign(kept, schema.safeParse({ [id]: value }).data);
  return kept;
}
export const sanitizeCustomProviderIcons = (value: SettingsDocument[string]) => keepValid(value, customProviderIconsSchema);
export const sanitizeCustomProviderLogos = (value: SettingsDocument[string]) => keepValid(value, customProviderLogosSchema);

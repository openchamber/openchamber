import { z } from 'zod';
import type { SettingsDocument } from './settings-helpers.js';
import { PROVIDER_LOGO_MIMES } from '../appearance/provider-logo-routes.js';

export const customProviderIcon = z.enum(['server', 'cloud', 'database', 'terminal', 'code', 'ai']);
export const customProviderIconsSchema = z.record(
  z.string().trim().min(1).max(128),
  customProviderIcon,
);
const CUSTOM_PROVIDER_ICONS_MAX = 256;

export const sanitizeCustomProviderIcons = (value: SettingsDocument[string]) => {
  const record = z.record(z.string(), z.unknown()).safeParse(value);
  if (!record.success) return undefined;
  const result: z.infer<typeof customProviderIconsSchema> = {};
  for (const [providerID, icon] of Object.entries(record.data).slice(0, CUSTOM_PROVIDER_ICONS_MAX)) {
    const entry = customProviderIconsSchema.safeParse({ [providerID]: icon });
    if (entry.success) Object.assign(result, entry.data);
  }
  return result;
};

export const customProviderLogosSchema = z.record(
  z.string().trim().min(1).max(128),
  z.object({
    mime: z.enum(PROVIDER_LOGO_MIMES),
    updatedAt: z.number().int().positive(),
  }),
);

export const sanitizeCustomProviderLogos = (value: SettingsDocument[string]) => {
  const record = z.record(z.string(), z.unknown()).safeParse(value);
  if (!record.success) return undefined;
  const result: z.infer<typeof customProviderLogosSchema> = {};
  for (const [providerID, logo] of Object.entries(record.data).slice(0, CUSTOM_PROVIDER_ICONS_MAX)) {
    const entry = customProviderLogosSchema.safeParse({ [providerID]: logo });
    if (entry.success) Object.assign(result, entry.data);
  }
  return result;
};

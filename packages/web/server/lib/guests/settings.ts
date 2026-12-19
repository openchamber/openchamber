import { GUEST_SETTING_VALUE_MAX, type GuestSettingField, type GuestSettingsSection } from '@openchamber/sdk';
import type { GuestAuthEntry } from './auth-store.js';
import type { GuestRecord } from './contracts.js';

export const acceptsSetting = (field: GuestSettingField, value: string): boolean => {
  switch (field.type) {
    case 'boolean': return value === 'true' || value === 'false';
    case 'select': return field.options.some((option) => option.value === value);
    case 'text': return value.length <= GUEST_SETTING_VALUE_MAX && (!field.secret || value.length > 0);
  }
};

export const extensionSettingsOf = (entry: GuestAuthEntry | null | undefined, sections: GuestSettingsSection[] = []) => {
  const settings: Record<string, string> = {};
  const secrets: Record<string, string> = {};
  for (const { fields } of sections) {
    for (const field of fields) {
      const saved = entry?.extensionSettings?.[field.id];
      const secret = field.type === 'text' && field.secret === true;
      if (saved && saved.secret === secret && acceptsSetting(field, saved.value)) {
        if (secret) secrets[field.id] = saved.value;
        else settings[field.id] = saved.value;
      } else if (!secret && field.default !== undefined) {
        settings[field.id] = String(field.default);
      }
    }
  }
  return { settings, secrets };
};

export const serviceSettingsOf = (entry: GuestAuthEntry | null | undefined, guest: Pick<GuestRecord, 'integration' | 'settings'>) => {
  const declared = new Set(guest.integration?.settings?.map(({ id }) => id));
  const integration = Object.entries(entry?.settings ?? {}).filter(([id]) => declared.has(id));
  const { settings, secrets } = extensionSettingsOf(entry, guest.settings);
  return { ...Object.fromEntries(integration), ...settings, ...secrets };
};
